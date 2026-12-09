import { prisma } from "@/lib/db";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { RegulatoryClient } from "./regulatory-client";

export default async function RegulatoryPage() {
  const actor = await requireServerActorContext();

  const [sources, announcements, documents] = await Promise.all([
    prisma.regulatorySource.findMany({
      include: {
        verifiedBy: { select: { fullName: true } },
        _count: { select: { announcements: true, documents: true } },
      },
      orderBy: [{ verificationStatus: "asc" }, { name: "asc" }],
    }),
    prisma.ingestedAnnouncement.findMany({
      include: {
        source: { select: { id: true, name: true, verificationStatus: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.regulatoryDocument.findMany({
      include: {
        source: { select: { id: true, name: true } },
        supersedesDocument: { select: { id: true, title: true, versionNumber: true } },
        provisions: { select: { id: true, articleNumber: true, heading: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  return (
    <RegulatoryClient
      canManageSources={hasPermission(actor.permissions, PERMISSIONS.REGULATORY_MANAGE_SOURCES)}
      canReview={hasPermission(actor.permissions, PERMISSIONS.REGULATORY_REVIEW)}
      canApprove={hasPermission(actor.permissions, PERMISSIONS.REGULATORY_APPROVE)}
      sources={sources.map((s) => ({
        id: s.id,
        name: s.name,
        organizationName: s.organizationName,
        sourceType: s.sourceType,
        officialWebsiteUrl: s.officialWebsiteUrl,
        telegramChannelUrl: s.telegramChannelUrl,
        telegramHandle: s.telegramHandle,
        jurisdiction: s.jurisdiction,
        topics: s.topics,
        authorityLevel: s.authorityLevel,
        verificationStatus: s.verificationStatus,
        verificationNotes: s.verificationNotes,
        verifiedByName: s.verifiedBy?.fullName ?? null,
        lastSuccessfulCheckAt: s.lastSuccessfulCheckAt
          ? s.lastSuccessfulCheckAt.toISOString()
          : null,
        announcementsCount: s._count.announcements,
        documentsCount: s._count.documents,
      }))}
      announcements={announcements.map((a) => ({
        id: a.id,
        sourceName: a.source.name,
        sourceUrl: a.sourceUrl,
        rawText: a.rawText,
        language: a.language,
        classification: a.classification,
        reviewStatus: a.reviewStatus,
        severity: a.severity,
        contentHash: a.contentHash,
        publishedAt: a.publishedAt ? a.publishedAt.toISOString() : null,
      }))}
      documents={documents.map((d) => ({
        id: d.id,
        title: d.title,
        documentIdentifier: d.documentIdentifier,
        sourceName: d.source.name,
        taxCategory: d.taxCategory,
        documentType: d.documentType,
        versionNumber: d.versionNumber,
        reviewStatus: d.reviewStatus,
        contentHash: d.contentHash,
        originalUrl: d.originalUrl,
        extractedPreview: d.extractedText ? d.extractedText.slice(0, 320) : null,
        provisionsCount: d.provisions.length,
        effectiveDate: d.effectiveDate ? d.effectiveDate.toISOString().slice(0, 10) : null,
        supersedesTitle: d.supersedesDocument
          ? `${d.supersedesDocument.title} (v${d.supersedesDocument.versionNumber})`
          : null,
      }))}
    />
  );
}
