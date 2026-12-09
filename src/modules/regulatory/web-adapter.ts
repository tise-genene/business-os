import {
  AlertSeverity,
  PipelineStage,
  RegulatoryClassification,
  ReviewStatus,
  SourceVerificationStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { privateStorage } from "@/lib/storage";
import {
  extractDocumentLinksFromHtml,
  extractTextFromDocumentBuffer,
  htmlToReadableText,
  splitIntoLegalProvisions,
} from "./document-extractor";
import { classifyAnnouncementText, detectLanguage } from "./telegram-adapter";

export interface WebFetchResult {
  sourceId: string;
  sourceName: string;
  itemsDiscovered: number;
  itemsNew: number;
  documentsDownloaded: number;
}

export async function fetchAndIngestWebSource(
  sourceId: string,
  options?: { maxPdfDownloads?: number },
): Promise<WebFetchResult> {
  const source = await prisma.regulatorySource.findUnique({
    where: { id: sourceId },
  });

  if (!source || !source.officialWebsiteUrl) {
    throw new NotFoundError("Web regulatory source or URL not found");
  }
  if (source.verificationStatus !== SourceVerificationStatus.VERIFIED) {
    throw new ForbiddenError(
      "Web regulatory source must be VERIFIED before automated ingestion runs.",
    );
  }

  const run = await prisma.sourceCheckRun.create({
    data: { sourceId: source.id, status: "RUNNING" },
  });

  const maxPdfDownloads = options?.maxPdfDownloads ?? 3;

  try {
    const response = await fetch(source.officialWebsiteUrl, {
      headers: { "User-Agent": "EaglePathwayRegulatoryMonitor/1.0" },
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching ${source.officialWebsiteUrl}`);
    }

    const html = await response.text();
    const pageText = htmlToReadableText(html);
    const links = extractDocumentLinksFromHtml(source.officialWebsiteUrl, html);

    let itemsNew = 0;
    let documentsDownloaded = 0;

    // 1. Capture portal snapshot / discovered links announcement if content changed
    const snapshotText = [
      `Source snapshot from ${source.officialWebsiteUrl}`,
      `Discovered ${links.length} relevant legal/tax links:`,
      ...links.slice(0, 15).map((l) => `- ${l.label}: ${l.url}`),
      "",
      pageText.slice(0, 1500),
    ].join("\n");

    const snapshotHash = sha256Hex(`${source.id}:${snapshotText}`);
    const existingSnap = await prisma.ingestedAnnouncement.findFirst({
      where: { sourceId: source.id, contentHash: snapshotHash },
    });

    let snapshotAnnouncementId: string | null = existingSnap?.id ?? null;
    if (!existingSnap) {
      const triaged = classifyAnnouncementText(snapshotText);
      const created = await prisma.ingestedAnnouncement.create({
        data: {
          sourceId: source.id,
          externalMessageId: `web-${snapshotHash.slice(0, 20)}`,
          sourceUrl: source.officialWebsiteUrl,
          publishedAt: new Date(),
          rawText: snapshotText,
          language: detectLanguage(snapshotText),
          contentHash: snapshotHash,
          attachmentUrls: links.filter((l) => l.isPdf).map((l) => l.url),
          classification: triaged.classification,
          pipelineStage: PipelineStage.PENDING_REVIEW,
          reviewStatus: ReviewStatus.PENDING,
          detectedReferences: triaged.detectedReferences,
          affectedTaxCategories: triaged.affectedTaxCategories,
          severity: triaged.severity,
        },
      });
      snapshotAnnouncementId = created.id;
      itemsNew += 1;

      await prisma.regulatoryAlert.create({
        data: {
          announcementId: created.id,
          title: `New regulatory content detected from ${source.organizationName}`,
          summary: `${links.length} legal/tax links detected on ${source.officialWebsiteUrl}. Pending human review.`,
          severity: AlertSeverity.NORMAL,
        },
      });
    }

    // 2. Download up to N linked PDFs/documents and extract Amharic/English text
    const pdfLinks = links.filter((l) => l.isPdf).slice(0, maxPdfDownloads);
    for (const pdfLink of pdfLinks) {
      try {
        const docRes = await fetch(pdfLink.url, {
          headers: { "User-Agent": "EaglePathwayRegulatoryMonitor/1.0" },
          signal: AbortSignal.timeout(15000),
        });
        if (!docRes.ok) continue;

        const arrayBuf = await docRes.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        if (buf.byteLength === 0) continue;

        const contentHash = sha256Hex(buf);
        const alreadyStored = await prisma.regulatoryDocument.findFirst({
          where: { sourceId: source.id, contentHash },
        });
        if (alreadyStored) continue;

        const mimeType = docRes.headers.get("content-type") ?? "application/pdf";
        const filename = pdfLink.url.split("/").pop()?.split("?")[0] ?? "document.pdf";
        const stored = await privateStorage.putObject(
          `regulatory/${source.id}`,
          filename,
          buf,
        );

        let extractedText = "";
        try {
          extractedText = await extractTextFromDocumentBuffer(buf, mimeType, filename);
        } catch {
          extractedText = `[Binary PDF preserved at ${stored.storageKey}; automated text extraction failed or requires OCR]`;
        }

        const triaged = classifyAnnouncementText(`${pdfLink.label}\n${extractedText.slice(0, 2000)}`);
        const doc = await prisma.regulatoryDocument.create({
          data: {
            sourceId: source.id,
            announcementId: snapshotAnnouncementId,
            title: pdfLink.label.slice(0, 220),
            jurisdiction: source.jurisdiction,
            taxCategory: triaged.affectedTaxCategories[0] ?? "GENERAL_TAX",
            documentType:
              triaged.classification === RegulatoryClassification.UNCLASSIFIED
                ? RegulatoryClassification.OFFICIAL_ANNOUNCEMENT
                : triaged.classification,
            publicationDate: new Date(),
            storageKey: stored.storageKey,
            originalUrl: pdfLink.url,
            mimeType,
            contentHash,
            extractedText: extractedText || null,
            reviewStatus: ReviewStatus.PENDING,
          },
        });

        if (extractedText) {
          const provisions = splitIntoLegalProvisions(extractedText, doc.effectiveDate);
          if (provisions.length > 0) {
            await prisma.legalProvision.createMany({
              data: provisions.slice(0, 50).map((p) => ({
                documentId: doc.id,
                articleNumber: p.articleNumber,
                heading: p.heading,
                provisionText: p.provisionText,
                language: p.language,
              })),
            });
          }
        }

        await prisma.regulatoryAlert.create({
          data: {
            documentId: doc.id,
            title: `New official document fetched: ${doc.title}`,
            summary: `Fetched from ${source.name} (${pdfLink.url}). Requires human legal verification before indexing rules.`,
            severity: AlertSeverity.HIGH,
          },
        });

        documentsDownloaded += 1;
      } catch {
        // Individual PDF fetch failure should not abort the entire source run
      }
    }

    await prisma.$transaction([
      prisma.sourceCheckRun.update({
        where: { id: run.id },
        data: {
          status: "SUCCEEDED",
          finishedAt: new Date(),
          itemsDiscovered: links.length,
          itemsNew,
        },
      }),
      prisma.regulatorySource.update({
        where: { id: source.id },
        data: { lastSuccessfulCheckAt: new Date() },
      }),
    ]);

    return {
      sourceId: source.id,
      sourceName: source.name,
      itemsDiscovered: links.length,
      itemsNew,
      documentsDownloaded,
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? `${err.message}${
            (err as { cause?: { code?: string } }).cause?.code
              ? ` (${(err as { cause?: { code?: string } }).cause?.code})`
              : ""
          }`
        : String(err);

    await prisma.sourceCheckRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        errorMessage: message,
      },
    });
    throw new Error(`Web check failed for ${source.name}: ${message}`);
  }
}
