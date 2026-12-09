import {
  AuthorityLevel,
  Jurisdiction,
  RegulatorySourceType,
  SourceVerificationStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { recordAuditEvent } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export const createSourceSchema = z.object({
  name: z.string().trim().min(2).max(160),
  organizationName: z.string().trim().min(2).max(160),
  sourceType: z.nativeEnum(RegulatorySourceType),
  officialWebsiteUrl: z.string().url().optional().nullable(),
  telegramChannelUrl: z.string().url().optional().nullable(),
  telegramHandle: z.string().trim().max(80).optional().nullable(),
  jurisdiction: z.nativeEnum(Jurisdiction),
  topics: z.array(z.string().trim().min(1)).min(1),
  authorityLevel: z.nativeEnum(AuthorityLevel),
  monitoringFrequencyMinutes: z.number().int().min(15).max(10080).default(360),
});

export const verifySourceSchema = z.object({
  sourceId: z.string().min(1),
  status: z.nativeEnum(SourceVerificationStatus),
  verificationNotes: z.string().trim().min(3, "Verification rationale is required").max(1000),
});

export const INITIAL_ETHIOPIAN_SOURCES: Array<
  z.input<typeof createSourceSchema> & {
    initialStatus: SourceVerificationStatus;
    initialNotes: string;
  }
> = [
  {
    name: "Ministry of Revenue — Domestic Law Directives",
    organizationName: "Federal Ministry of Revenue (MoR)",
    sourceType: RegulatorySourceType.WEBSITE,
    officialWebsiteUrl: "https://www.mor.gov.et/domestic-law-directive",
    jurisdiction: Jurisdiction.FEDERAL,
    topics: ["VAT", "Withholding Tax", "Income Tax", "Tax Directives", "eTax"],
    authorityLevel: AuthorityLevel.REVENUE_AUTHORITY,
    monitoringFrequencyMinutes: 360,
    initialStatus: SourceVerificationStatus.VERIFIED,
    initialNotes: "Official federal government .gov.et domain (mor.gov.et).",
  },
  {
    name: "Ministry of Revenue — Domestic Law Regulations",
    organizationName: "Federal Ministry of Revenue (MoR)",
    sourceType: RegulatorySourceType.WEBSITE,
    officialWebsiteUrl: "https://www.mor.gov.et/domestic-law-regulation",
    jurisdiction: Jurisdiction.FEDERAL,
    topics: ["Tax Regulations", "VAT", "Income Tax", "Turnover Tax"],
    authorityLevel: AuthorityLevel.REVENUE_AUTHORITY,
    monitoringFrequencyMinutes: 360,
    initialStatus: SourceVerificationStatus.VERIFIED,
    initialNotes: "Official federal government .gov.et domain (mor.gov.et).",
  },
  {
    name: "Ministry of Revenue — Official Telegram Channel (Pending Direct Verification)",
    organizationName: "Federal Ministry of Revenue (MoR)",
    sourceType: RegulatorySourceType.TELEGRAM_CHANNEL,
    officialWebsiteUrl: "https://mor.gov.et/",
    telegramChannelUrl: "https://t.me/MoREthiopiaOfficial",
    telegramHandle: "MoREthiopiaOfficial",
    jurisdiction: Jurisdiction.FEDERAL,
    topics: ["Tax Notices", "Deadlines", "eTax", "TASS", "Directives"],
    authorityLevel: AuthorityLevel.REVENUE_AUTHORITY,
    monitoringFrequencyMinutes: 120,
    initialStatus: SourceVerificationStatus.UNVERIFIED,
    initialNotes:
      "Pending reviewer cross-check against official mor.gov.et social links before marking authoritative.",
  },
  {
    name: "MoR East Addis Ababa Branch Telegram (Pending Direct Verification)",
    organizationName: "MoR East Addis Ababa Taxpayer Branch",
    sourceType: RegulatorySourceType.TELEGRAM_CHANNEL,
    officialWebsiteUrl: "https://mor.gov.et/",
    telegramChannelUrl: "https://t.me/moreastaa",
    telegramHandle: "moreastaa",
    jurisdiction: Jurisdiction.FEDERAL,
    topics: ["Branch Notices", "Filing Schedules", "Taxpayer Guidance"],
    authorityLevel: AuthorityLevel.REVENUE_AUTHORITY,
    monitoringFrequencyMinutes: 240,
    initialStatus: SourceVerificationStatus.UNVERIFIED,
    initialNotes:
      "Pending reviewer verification of official East Addis Ababa branch channel ownership.",
  },
  {
    name: "Ethiopian Ministry of Justice — Federal Laws & Proclamations",
    organizationName: "Ethiopian Ministry of Justice (MoJ)",
    sourceType: RegulatorySourceType.LEGAL_REPOSITORY,
    officialWebsiteUrl: "https://justice.gov.et/",
    jurisdiction: Jurisdiction.FEDERAL,
    topics: ["Proclamations", "Regulations", "Directives", "Business & Tax Law"],
    authorityLevel: AuthorityLevel.PRIMARY_LEGISLATION,
    monitoringFrequencyMinutes: 720,
    initialStatus: SourceVerificationStatus.VERIFIED,
    initialNotes: "Official federal government legal publication repository (justice.gov.et).",
  },
  {
    name: "Ministry of Finance — Tax Laws & Fiscal Directives",
    organizationName: "Federal Ministry of Finance (MoF)",
    sourceType: RegulatorySourceType.WEBSITE,
    officialWebsiteUrl: "https://www.mofed.gov.et/",
    jurisdiction: Jurisdiction.FEDERAL,
    topics: ["Fiscal Policy", "Tax Proclamations", "Financial Directives"],
    authorityLevel: AuthorityLevel.MINISTRY_GUIDANCE,
    monitoringFrequencyMinutes: 720,
    initialStatus: SourceVerificationStatus.VERIFIED,
    initialNotes: "Official federal government .gov.et domain (mofed.gov.et).",
  },
  {
    name: "Addis Ababa City Administration Revenue Bureau",
    organizationName: "Addis Ababa Revenue Bureau",
    sourceType: RegulatorySourceType.WEBSITE,
    officialWebsiteUrl: "https://aacarb.gov.et/",
    jurisdiction: Jurisdiction.ADDIS_ABABA,
    topics: ["Regional Tax", "Turnover Tax", "Business Compliance", "Addis Ababa"],
    authorityLevel: AuthorityLevel.REGIONAL_BUREAU,
    monitoringFrequencyMinutes: 720,
    initialStatus: SourceVerificationStatus.VERIFIED,
    initialNotes: "Official Addis Ababa City Administration .gov.et domain (aacarb.gov.et).",
  },
  {
    name: "Oromia Revenue Bureau",
    organizationName: "Oromia Regional State Revenue Bureau",
    sourceType: RegulatorySourceType.WEBSITE,
    officialWebsiteUrl: "https://orb.gov.et/",
    jurisdiction: Jurisdiction.OROMIA,
    topics: ["Regional Tax", "Oromia Compliance"],
    authorityLevel: AuthorityLevel.REGIONAL_BUREAU,
    monitoringFrequencyMinutes: 1440,
    initialStatus: SourceVerificationStatus.VERIFIED,
    initialNotes: "Official Oromia regional government .gov.et domain (orb.gov.et).",
  },
  {
    name: "Ethiopian Customs Commission",
    organizationName: "Ethiopian Customs Commission (ECC)",
    sourceType: RegulatorySourceType.WEBSITE,
    officialWebsiteUrl: "https://www.ecc.gov.et/",
    jurisdiction: Jurisdiction.FEDERAL,
    topics: ["Customs", "Import Duties", "Valuation"],
    authorityLevel: AuthorityLevel.CUSTOMS_AUTHORITY,
    monitoringFrequencyMinutes: 1440,
    initialStatus: SourceVerificationStatus.VERIFIED,
    initialNotes: "Official federal government .gov.et domain (ecc.gov.et).",
  },
];

export async function listRegulatorySources(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_READ);
  return prisma.regulatorySource.findMany({
    include: {
      verifiedBy: { select: { id: true, fullName: true, email: true } },
      _count: {
        select: { announcements: true, documents: true, checkRuns: true },
      },
    },
    orderBy: [{ verificationStatus: "asc" }, { name: "asc" }],
  });
}

export async function createRegulatorySource(
  ctx: ActorContext,
  rawInput: z.input<typeof createSourceSchema>,
) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_MANAGE_SOURCES);

  const parsed = createSourceSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid regulatory source details", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const source = await tx.regulatorySource.create({
      data: {
        name: parsed.data.name,
        organizationName: parsed.data.organizationName,
        sourceType: parsed.data.sourceType,
        officialWebsiteUrl: parsed.data.officialWebsiteUrl ?? null,
        telegramChannelUrl: parsed.data.telegramChannelUrl ?? null,
        telegramHandle: parsed.data.telegramHandle ?? null,
        jurisdiction: parsed.data.jurisdiction,
        topics: parsed.data.topics,
        authorityLevel: parsed.data.authorityLevel,
        monitoringFrequencyMinutes: parsed.data.monitoringFrequencyMinutes,
        verificationStatus: SourceVerificationStatus.UNVERIFIED,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "regulatory.source_registered",
      entityType: "RegulatorySource",
      entityId: source.id,
      metadata: {
        name: source.name,
        sourceType: source.sourceType,
        verificationStatus: source.verificationStatus,
      },
    });

    return source;
  });
}

export async function verifyRegulatorySource(
  ctx: ActorContext,
  rawInput: z.input<typeof verifySourceSchema>,
) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_APPROVE);

  const parsed = verifySourceSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid verification request", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.regulatorySource.findUnique({
      where: { id: parsed.data.sourceId },
    });
    if (!existing) {
      throw new NotFoundError("Regulatory source not found");
    }

    const updated = await tx.regulatorySource.update({
      where: { id: existing.id },
      data: {
        verificationStatus: parsed.data.status,
        verifiedByUserId: ctx.userId,
        verifiedAt: new Date(),
        verificationNotes: parsed.data.verificationNotes,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "regulatory.source_verification_updated",
      entityType: "RegulatorySource",
      entityId: updated.id,
      metadata: {
        previousStatus: existing.verificationStatus,
        newStatus: updated.verificationStatus,
        notes: parsed.data.verificationNotes,
      },
    });

    return updated;
  });
}

export async function seedInitialRegulatorySources(actorUserId?: string) {
  for (const item of INITIAL_ETHIOPIAN_SOURCES) {
    const existing = await prisma.regulatorySource.findUnique({
      where: {
        name_sourceType: {
          name: item.name,
          sourceType: item.sourceType,
        },
      },
    });

    if (!existing) {
      await prisma.regulatorySource.create({
        data: {
          name: item.name,
          organizationName: item.organizationName,
          sourceType: item.sourceType,
          officialWebsiteUrl: item.officialWebsiteUrl ?? null,
          telegramChannelUrl: item.telegramChannelUrl ?? null,
          telegramHandle: item.telegramHandle ?? null,
          jurisdiction: item.jurisdiction,
          topics: item.topics,
          authorityLevel: item.authorityLevel,
          monitoringFrequencyMinutes: item.monitoringFrequencyMinutes ?? 360,
          verificationStatus: item.initialStatus,
          verifiedByUserId:
            item.initialStatus === SourceVerificationStatus.VERIFIED
              ? actorUserId ?? null
              : null,
          verifiedAt:
            item.initialStatus === SourceVerificationStatus.VERIFIED ? new Date() : null,
          verificationNotes: item.initialNotes,
        },
      });
    }
  }
}
