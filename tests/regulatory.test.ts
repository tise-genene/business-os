import { beforeEach, describe, expect, it } from "vitest";
import {
  AuthorityLevel,
  Jurisdiction,
  RegulatoryClassification,
  RegulatorySourceType,
  ReviewStatus,
  SourceVerificationStatus,
} from "@prisma/client";
import { ForbiddenError } from "@/lib/errors";
import { registerUser, resolveSession } from "@/modules/identity/auth";
import {
  addMemberToOrganization,
  createOrganization,
} from "@/modules/identity/organization";
import {
  createRegulatorySource,
  verifyRegulatorySource,
} from "@/modules/regulatory/registry";
import {
  classifyAnnouncementText,
  detectLanguage,
  ingestTelegramMessagesForSource,
  parsePublicTelegramHtml,
} from "@/modules/regulatory/telegram-adapter";
import {
  approveOrRejectDocument,
  registerRegulatoryDocument,
  reviewAnnouncement,
} from "@/modules/regulatory/review";
import { resetTestDatabase } from "./helpers";

describe("Ethiopian Regulatory Intelligence Pipeline", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("blocks ingestion from UNVERIFIED Telegram sources and verifies provenance after human approval", async () => {
    const owner = await registerUser({
      email: "reg-owner@eaglepathway.et",
      password: "Password123!",
      fullName: "Reg Owner",
    });
    const org = await createOrganization(
      owner.user.id,
      { name: "Eagle Pathway", slug: "eagle-reg" },
      { sessionId: owner.sessionId },
    );
    const ownerCtx = (await resolveSession(owner.sessionToken))!.actorContext!;

    // Register Telegram source (starts UNVERIFIED)
    const source = await createRegulatorySource(ownerCtx, {
      name: "MoR Telegram",
      organizationName: "Ministry of Revenue",
      sourceType: RegulatorySourceType.TELEGRAM_CHANNEL,
      telegramChannelUrl: "https://t.me/MoREthiopiaOfficial",
      telegramHandle: "MoREthiopiaOfficial",
      jurisdiction: Jurisdiction.FEDERAL,
      topics: ["VAT", "Directives"],
      authorityLevel: AuthorityLevel.REVENUE_AUTHORITY,
    });
    expect(source.verificationStatus).toBe(SourceVerificationStatus.UNVERIFIED);

    const sampleMessages = [
      {
        externalMessageId: "1001",
        sourceUrl: "https://t.me/MoREthiopiaOfficial/1001",
        publishedAt: new Date("2026-10-01T09:00:00Z"),
        rawText:
          "የገቢዎች ሚኒስቴር Directive No. 185/2026 regarding VAT filing deadline on eTax.",
        attachmentUrls: ["https://www.mor.gov.et/directive-185.pdf"],
      },
    ];

    // Unverified source ingestion must be rejected
    await expect(
      ingestTelegramMessagesForSource(source.id, sampleMessages),
    ).rejects.toThrow(ForbiddenError);

    // Non-approver (Operations Coordinator) cannot verify source
    const ops = await registerUser({
      email: "ops-reg@eaglepathway.et",
      password: "Password123!",
      fullName: "Ops User",
    });
    const opsRole = org.roles.find((r) => r.key === "OPERATIONS_COORDINATOR")!;
    await addMemberToOrganization(ownerCtx, {
      email: "ops-reg@eaglepathway.et",
      roleId: opsRole.id,
    });
    const { loginUser } = await import("@/modules/identity/auth");
    const opsLogin = await loginUser({
      email: "ops-reg@eaglepathway.et",
      password: "Password123!",
    });
    const opsCtx = (await resolveSession(opsLogin.sessionToken))!.actorContext!;

    await expect(
      verifyRegulatorySource(opsCtx, {
        sourceId: source.id,
        status: SourceVerificationStatus.VERIFIED,
        verificationNotes: "Attempted unauthorized verification",
      }),
    ).rejects.toThrow(ForbiddenError);

    // Owner / Regulatory Reviewer verifies the source
    const verified = await verifyRegulatorySource(ownerCtx, {
      sourceId: source.id,
      status: SourceVerificationStatus.VERIFIED,
      verificationNotes: "Confirmed linked on official mor.gov.et footer.",
    });
    expect(verified.verificationStatus).toBe(SourceVerificationStatus.VERIFIED);

    // Ingest once, then ingest again to prove SHA-256 / externalMessageId deduplication
    const firstIngest = await ingestTelegramMessagesForSource(source.id, sampleMessages);
    expect(firstIngest.itemsNew).toBe(1);
    const secondIngest = await ingestTelegramMessagesForSource(source.id, sampleMessages);
    expect(secondIngest.itemsNew).toBe(0);

    // Register document v1 and superseding v2, then approve
    const docV1 = await registerRegulatoryDocument(ownerCtx, {
      sourceId: source.id,
      documentIdentifier: "Directive 185/2026",
      title: "VAT eTax Filing Directive",
      jurisdiction: Jurisdiction.FEDERAL,
      taxCategory: "VAT",
      documentType: RegulatoryClassification.DIRECTIVE,
      effectiveDate: new Date("2026-10-15"),
      extractedText: "Article 1: VAT returns must be submitted electronically.",
    });
    expect(docV1.versionNumber).toBe(1);
    expect(docV1.reviewStatus).toBe(ReviewStatus.PENDING);

    const docV2 = await registerRegulatoryDocument(ownerCtx, {
      sourceId: source.id,
      documentIdentifier: "Directive 185/2026-A",
      title: "VAT eTax Filing Directive (Amended)",
      jurisdiction: Jurisdiction.FEDERAL,
      taxCategory: "VAT",
      documentType: RegulatoryClassification.AMENDMENT,
      effectiveDate: new Date("2026-11-01"),
      extractedText: "Article 1 (Amended): VAT returns submitted via eTax portal.",
      supersedesDocumentId: docV1.id,
    });
    expect(docV2.versionNumber).toBe(2);

    const approvedDoc = await approveOrRejectDocument(ownerCtx, {
      documentId: docV2.id,
      decision: "APPROVED",
      reviewNotes: "Verified against MoR official PDF.",
    });
    expect(approvedDoc.reviewStatus).toBe(ReviewStatus.APPROVED);

    const { prisma } = await import("@/lib/db");
    const announcements = await prisma.ingestedAnnouncement.findMany({
      where: { sourceId: source.id },
    });
    expect(announcements).toHaveLength(1);
    expect(announcements[0]?.reviewStatus).toBe(ReviewStatus.PENDING);

    const reviewedAnn = await reviewAnnouncement(ownerCtx, {
      announcementId: announcements[0]!.id,
      decision: "APPROVED",
      reviewNotes: "Cross-checked with Directive 185/2026.",
    });
    expect(reviewedAnn.reviewStatus).toBe(ReviewStatus.APPROVED);
  });

  it("detects Amharic/bilingual language, classifies drafts safely, and parses public Telegram HTML", () => {
    expect(detectLanguage("የገቢዎች ሚኒስቴር ማስታወቂያ")).toBe("AMHARIC");
    expect(detectLanguage("Ministry of Revenue VAT Notice")).toBe("ENGLISH");
    expect(detectLanguage("የገቢዎች ሚኒስቴር VAT Directive")).toBe("BILINGUAL");

    const draft = classifyAnnouncementText("Draft regulation on withholding tax ረቂቅ");
    expect(draft.classification).toBe(RegulatoryClassification.DRAFT_LEGISLATION);
    expect(draft.affectedTaxCategories).toContain("WITHHOLDING_TAX");

    const html = `
      <div class="tgme_widget_message_wrap" data-post="MoREthiopiaOfficial/42">
        <div class="tgme_widget_message_text">Important VAT notice <a href="https://mor.gov.et/notice.pdf">PDF</a></div>
        <time datetime="2026-11-10T08:30:00+00:00"></time>
      </div>
    `;
    const parsed = parsePublicTelegramHtml("MoREthiopiaOfficial", html);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.externalMessageId).toBe("42");
    expect(parsed[0]?.attachmentUrls).toContain("https://mor.gov.et/notice.pdf");
  });
});
