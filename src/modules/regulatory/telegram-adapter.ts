import {
  AlertSeverity,
  ContentLanguage,
  PipelineStage,
  RegulatoryClassification,
  ReviewStatus,
  SourceVerificationStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { ForbiddenError, NotFoundError } from "@/lib/errors";

export interface RawTelegramMessage {
  externalMessageId: string;
  sourceUrl: string;
  publishedAt: Date | null;
  rawText: string;
  attachmentUrls: string[];
}

export function detectLanguage(text: string): ContentLanguage {
  const hasEthiopic = /[\u1200-\u137F]/.test(text);
  const hasLatin = /[a-zA-Z]{3,}/.test(text);
  if (hasEthiopic && hasLatin) return ContentLanguage.BILINGUAL;
  if (hasEthiopic) return ContentLanguage.AMHARIC;
  if (hasLatin) return ContentLanguage.ENGLISH;
  return ContentLanguage.UNKNOWN;
}

/**
 * Classifies an announcement into an initial triage category.
 * Critical invariant: a draft or social announcement is never automatically
 * elevated to an enacted/approved legal rule without human review.
 */
export function classifyAnnouncementText(text: string): {
  classification: RegulatoryClassification;
  severity: AlertSeverity;
  affectedTaxCategories: string[];
  detectedReferences: string[];
} {
  const lower = text.toLowerCase();

  let classification: RegulatoryClassification = RegulatoryClassification.OFFICIAL_ANNOUNCEMENT;
  let severity: AlertSeverity = AlertSeverity.NORMAL;

  if (lower.includes("draft") || text.includes("ረቂቅ")) {
    classification = RegulatoryClassification.DRAFT_LEGISLATION;
    severity = AlertSeverity.HIGH;
  } else if (lower.includes("amendment") || text.includes("ማሻሻያ")) {
    classification = RegulatoryClassification.AMENDMENT;
    severity = AlertSeverity.CRITICAL;
  } else if (lower.includes("proclamation") || text.includes("አዋጅ")) {
    classification = RegulatoryClassification.PROCLAMATION;
    severity = AlertSeverity.CRITICAL;
  } else if (lower.includes("directive") || text.includes("መመሪያ")) {
    classification = RegulatoryClassification.DIRECTIVE;
    severity = AlertSeverity.CRITICAL;
  } else if (lower.includes("regulation") || text.includes("ደንብ")) {
    classification = RegulatoryClassification.REGULATION;
    severity = AlertSeverity.CRITICAL;
  } else if (lower.includes("deadline") || lower.includes("due date") || text.includes("የመጨረሻ ቀን")) {
    classification = RegulatoryClassification.TAX_DEADLINE;
    severity = AlertSeverity.HIGH;
  } else if (lower.includes("etax") || lower.includes("tass") || lower.includes("filing")) {
    classification = RegulatoryClassification.FILING_INSTRUCTION;
    severity = AlertSeverity.HIGH;
  }

  const affectedTaxCategories: string[] = [];
  if (lower.includes("vat") || text.includes("ተጨማሪ እሴት ታክስ")) affectedTaxCategories.push("VAT");
  if (lower.includes("withholding") || lower.includes("wht") || text.includes("ዊዝሆልዲንግ")) {
    affectedTaxCategories.push("WITHHOLDING_TAX");
  }
  if (lower.includes("income tax") || text.includes("የገቢ ግብር")) {
    affectedTaxCategories.push("INCOME_TAX");
  }
  if (lower.includes("turnover") || lower.includes("tot")) {
    affectedTaxCategories.push("TURNOVER_TAX");
  }

  const refMatches = text.match(/(?:Proclamation|Directive|Regulation|አዋጅ|መመሪያ)\s*(?:No\.?|ቁጥር)?\s*\d+\/\d+/gi) ?? [];

  return {
    classification,
    severity,
    affectedTaxCategories,
    detectedReferences: Array.from(new Set(refMatches)),
  };
}

/**
 * Parses Telegram's public web preview HTML (`https://t.me/s/<handle>`)
 * without bypassing any private access or authentication gates.
 */
export function parsePublicTelegramHtml(
  handle: string,
  html: string,
): RawTelegramMessage[] {
  const messages: RawTelegramMessage[] = [];
  const blockRegex =
    /<div class="tgme_widget_message_wrap[\s\S]*?data-post="([^"]+)"[\s\S]*?<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>([\s\S]*?)<time datetime="([^"]+)"/g;

  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(html)) !== null) {
    const dataPost = match[1] ?? "";
    const rawHtmlText = match[2] ?? "";
    const attachmentChunk = match[3] ?? "";
    const isoTime = match[4] ?? "";

    const msgId = dataPost.split("/")[1] ?? dataPost;
    const plainText = rawHtmlText
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/\s+\n/g, "\n")
      .trim();

    const hrefRegex = /href="(https?:\/\/[^"]+)"/g;
    const attachmentUrls: string[] = [];
    let hrefMatch: RegExpExecArray | null;
    while ((hrefMatch = hrefRegex.exec(attachmentChunk + " " + rawHtmlText)) !== null) {
      if (hrefMatch[1]) {
        attachmentUrls.push(hrefMatch[1]);
      }
    }

    if (plainText) {
      messages.push({
        externalMessageId: msgId,
        sourceUrl: `https://t.me/${handle}/${msgId}`,
        publishedAt: isoTime ? new Date(isoTime) : null,
        rawText: plainText,
        attachmentUrls: Array.from(new Set(attachmentUrls)),
      });
    }
  }

  return messages;
}

export async function ingestTelegramMessagesForSource(
  sourceId: string,
  messages: RawTelegramMessage[],
) {
  const source = await prisma.regulatorySource.findUnique({
    where: { id: sourceId },
  });

  if (!source) {
    throw new NotFoundError("Regulatory source not found");
  }

  if (source.verificationStatus !== SourceVerificationStatus.VERIFIED) {
    throw new ForbiddenError(
      "Cannot ingest authoritative pipeline items from an UNVERIFIED source.",
    );
  }

  let itemsNew = 0;

  for (const msg of messages) {
    const contentHash = sha256Hex(`${source.id}:${msg.externalMessageId}:${msg.rawText}`);
    const existing = await prisma.ingestedAnnouncement.findFirst({
      where: {
        OR: [
          { sourceId: source.id, externalMessageId: msg.externalMessageId },
          { sourceId: source.id, contentHash },
        ],
      },
    });

    if (existing) {
      continue;
    }

    const triaged = classifyAnnouncementText(msg.rawText);
    const language = detectLanguage(msg.rawText);

    await prisma.ingestedAnnouncement.create({
      data: {
        sourceId: source.id,
        externalMessageId: msg.externalMessageId,
        sourceUrl: msg.sourceUrl,
        publishedAt: msg.publishedAt,
        rawText: msg.rawText,
        language,
        contentHash,
        attachmentUrls: msg.attachmentUrls,
        classification: triaged.classification,
        pipelineStage: PipelineStage.PENDING_REVIEW,
        reviewStatus: ReviewStatus.PENDING,
        detectedReferences: triaged.detectedReferences,
        affectedTaxCategories: triaged.affectedTaxCategories,
        severity: triaged.severity,
      },
    });

    itemsNew += 1;
  }

  return { itemsDiscovered: messages.length, itemsNew };
}

export async function fetchAndIngestPublicTelegramChannel(sourceId: string) {
  const source = await prisma.regulatorySource.findUnique({
    where: { id: sourceId },
  });
  if (!source || !source.telegramHandle) {
    throw new NotFoundError("Telegram source or handle not found");
  }
  if (source.verificationStatus !== SourceVerificationStatus.VERIFIED) {
    throw new ForbiddenError(
      "Telegram source must be VERIFIED before automated ingestion runs.",
    );
  }

  const run = await prisma.sourceCheckRun.create({
    data: { sourceId: source.id, status: "RUNNING" },
  });

  try {
    const url = `https://t.me/s/${encodeURIComponent(source.telegramHandle)}`;
    const response = await fetch(url, {
      headers: { "User-Agent": "EaglePathwayRegulatoryMonitor/1.0" },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching ${url}`);
    }

    const html = await response.text();
    const parsed = parsePublicTelegramHtml(source.telegramHandle, html);
    const result = await ingestTelegramMessagesForSource(source.id, parsed);

    await prisma.$transaction([
      prisma.sourceCheckRun.update({
        where: { id: run.id },
        data: {
          status: "SUCCEEDED",
          finishedAt: new Date(),
          itemsDiscovered: result.itemsDiscovered,
          itemsNew: result.itemsNew,
        },
      }),
      prisma.regulatorySource.update({
        where: { id: source.id },
        data: { lastSuccessfulCheckAt: new Date() },
      }),
    ]);

    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.sourceCheckRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        errorMessage: message,
      },
    });
    throw err;
  }
}
