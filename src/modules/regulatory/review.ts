import {
  Jurisdiction,
  PipelineStage,
  RegulatoryClassification,
  ReviewStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { privateStorage } from "@/lib/storage";
import { recordAuditEvent } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export const reviewAnnouncementSchema = z.object({
  announcementId: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED", "NEEDS_LEGAL_COUNSEL"]),
  reviewNotes: z.string().trim().min(3).max(2000),
});

export const registerDocumentSchema = z.object({
  sourceId: z.string().min(1),
  announcementId: z.string().optional().nullable(),
  documentIdentifier: z.string().trim().max(120).optional().nullable(),
  title: z.string().trim().min(3).max(240),
  jurisdiction: z.nativeEnum(Jurisdiction),
  taxCategory: z.string().trim().min(2).max(80),
  documentType: z.nativeEnum(RegulatoryClassification),
  publicationDate: z.coerce.date().optional().nullable(),
  effectiveDate: z.coerce.date().optional().nullable(),
  originalUrl: z.string().url().optional().nullable(),
  extractedText: z.string().min(1),
  supersedesDocumentId: z.string().optional().nullable(),
});

export const reviewDocumentSchema = z.object({
  documentId: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNotes: z.string().trim().min(3).max(2000),
});

export async function listPendingAnnouncements(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_READ);
  return prisma.ingestedAnnouncement.findMany({
    include: {
      source: { select: { id: true, name: true, verificationStatus: true, sourceType: true } },
      reviewedBy: { select: { id: true, fullName: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function listRegulatoryDocuments(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_READ);
  return prisma.regulatoryDocument.findMany({
    include: {
      source: { select: { id: true, name: true, verificationStatus: true } },
      reviewedBy: { select: { id: true, fullName: true } },
      supersedesDocument: { select: { id: true, title: true, versionNumber: true } },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 50,
  });
}

export async function reviewAnnouncement(
  ctx: ActorContext,
  rawInput: z.input<typeof reviewAnnouncementSchema>,
) {
  if (rawInput.decision === "APPROVED") {
    assertPermission(ctx, PERMISSIONS.REGULATORY_APPROVE);
  } else {
    assertPermission(ctx, PERMISSIONS.REGULATORY_REVIEW);
  }

  const parsed = reviewAnnouncementSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid review decision", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.ingestedAnnouncement.findUnique({
      where: { id: parsed.data.announcementId },
    });
    if (!existing) {
      throw new NotFoundError("Announcement not found");
    }

    const nextStage =
      parsed.data.decision === "APPROVED"
        ? PipelineStage.APPROVED
        : parsed.data.decision === "REJECTED"
          ? PipelineStage.REJECTED
          : PipelineStage.PENDING_REVIEW;

    const updated = await tx.ingestedAnnouncement.update({
      where: { id: existing.id },
      data: {
        reviewStatus: parsed.data.decision as ReviewStatus,
        pipelineStage: nextStage,
        reviewedByUserId: ctx.userId,
        reviewedAt: new Date(),
        reviewNotes: parsed.data.reviewNotes,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "regulatory.announcement_reviewed",
      entityType: "IngestedAnnouncement",
      entityId: updated.id,
      metadata: {
        decision: parsed.data.decision,
        notes: parsed.data.reviewNotes,
      },
    });

    return updated;
  });
}

export async function registerRegulatoryDocument(
  ctx: ActorContext,
  rawInput: z.input<typeof registerDocumentSchema>,
) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_REVIEW);

  const parsed = registerDocumentSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid regulatory document", parsed.error.flatten());
  }

  const stored = await privateStorage.putObject(
    `regulatory/${parsed.data.sourceId}`,
    `${parsed.data.documentIdentifier ?? "document"}.txt`,
    Buffer.from(parsed.data.extractedText, "utf8"),
  );

  return prisma.$transaction(async (tx) => {
    let versionNumber = 1;
    if (parsed.data.supersedesDocumentId) {
      const prev = await tx.regulatoryDocument.findUnique({
        where: { id: parsed.data.supersedesDocumentId },
      });
      if (!prev) {
        throw new NotFoundError("Superseded document not found");
      }
      versionNumber = prev.versionNumber + 1;
    }

    const doc = await tx.regulatoryDocument.create({
      data: {
        sourceId: parsed.data.sourceId,
        announcementId: parsed.data.announcementId ?? null,
        documentIdentifier: parsed.data.documentIdentifier ?? null,
        title: parsed.data.title,
        jurisdiction: parsed.data.jurisdiction,
        taxCategory: parsed.data.taxCategory,
        documentType: parsed.data.documentType,
        publicationDate: parsed.data.publicationDate ?? null,
        effectiveDate: parsed.data.effectiveDate ?? null,
        storageKey: stored.storageKey,
        originalUrl: parsed.data.originalUrl ?? null,
        mimeType: "text/plain",
        contentHash: sha256Hex(parsed.data.extractedText),
        extractedText: parsed.data.extractedText,
        versionNumber,
        supersedesDocumentId: parsed.data.supersedesDocumentId ?? null,
        reviewStatus: ReviewStatus.PENDING,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "regulatory.document_registered",
      entityType: "RegulatoryDocument",
      entityId: doc.id,
      metadata: {
        title: doc.title,
        versionNumber: doc.versionNumber,
        contentHash: doc.contentHash,
      },
    });

    return doc;
  });
}

export async function approveOrRejectDocument(
  ctx: ActorContext,
  rawInput: z.input<typeof reviewDocumentSchema>,
) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_APPROVE);

  const parsed = reviewDocumentSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid document review input", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.regulatoryDocument.findUnique({
      where: { id: parsed.data.documentId },
    });
    if (!existing) {
      throw new NotFoundError("Regulatory document not found");
    }

    const updated = await tx.regulatoryDocument.update({
      where: { id: existing.id },
      data: {
        reviewStatus: parsed.data.decision as ReviewStatus,
        reviewedByUserId: ctx.userId,
        reviewedAt: new Date(),
        reviewNotes: parsed.data.reviewNotes,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "regulatory.document_reviewed",
      entityType: "RegulatoryDocument",
      entityId: updated.id,
      metadata: {
        decision: parsed.data.decision,
        versionNumber: updated.versionNumber,
        notes: parsed.data.reviewNotes,
      },
    });

    return updated;
  });
}
