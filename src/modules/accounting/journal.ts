import { JournalStatus } from "@prisma/client";
import Decimal from "decimal.js";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { toDecimal, toPrismaDecimal } from "@/lib/money";
import { recordAuditEvent, type DbClient } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export const journalLineSchema = z.object({
  accountId: z.string().min(1),
  debitEtb: z.union([z.string(), z.number()]).default("0"),
  creditEtb: z.union([z.string(), z.number()]).default("0"),
  description: z.string().trim().max(240).optional(),
  dimensionCustomerId: z.string().optional(),
  dimensionPayeeId: z.string().optional(),
});

export const postJournalSchema = z.object({
  entryDate: z.coerce.date(),
  description: z.string().trim().min(3).max(500),
  sourceType: z.string().trim().min(2).max(80).default("MANUAL"),
  sourceId: z.string().optional().nullable(),
  lines: z.array(journalLineSchema).min(2, "Journal entry must have at least two lines"),
});

export async function postJournalEntryInTx(
  tx: DbClient,
  ctx: Pick<ActorContext, "organizationId" | "userId">,
  rawInput: z.input<typeof postJournalSchema>,
) {
  const parsed = postJournalSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid journal entry", parsed.error.flatten());
  }

  let totalDebits = new Decimal(0);
  let totalCredits = new Decimal(0);

  const normalizedLines = parsed.data.lines.map((line, idx) => {
    const debit = toDecimal(line.debitEtb);
    const credit = toDecimal(line.creditEtb);

    if (debit.isNegative() || credit.isNegative()) {
      throw new ValidationError(`Line ${idx + 1}: negative amounts are not allowed`);
    }
    if ((debit.isZero() && credit.isZero()) || (!debit.isZero() && !credit.isZero())) {
      throw new ValidationError(
        `Line ${idx + 1}: must have strictly one positive debit or credit amount`,
      );
    }

    totalDebits = totalDebits.plus(debit);
    totalCredits = totalCredits.plus(credit);

    return {
      accountId: line.accountId,
      debit,
      credit,
      description: line.description ?? null,
      dimensionCustomerId: line.dimensionCustomerId ?? null,
      dimensionPayeeId: line.dimensionPayeeId ?? null,
    };
  });

  if (!totalDebits.equals(totalCredits) || totalDebits.lte(0)) {
    throw new ValidationError(
      `Journal entry does not balance: debits (${totalDebits.toFixed(4)}) != credits (${totalCredits.toFixed(4)})`,
    );
  }

  // Tenant isolation: verify every referenced GL account belongs to ctx.organizationId
  const uniqueAccountIds = Array.from(new Set(normalizedLines.map((l) => l.accountId)));
  const orgAccounts = await tx.account.findMany({
    where: {
      organizationId: ctx.organizationId,
      id: { in: uniqueAccountIds },
      isActive: true,
    },
    select: { id: true },
  });
  if (orgAccounts.length !== uniqueAccountIds.length) {
    throw new ValidationError(
      "One or more GL accounts do not belong to the active organization or are inactive",
    );
  }

  const count = await tx.journalEntry.count({
    where: { organizationId: ctx.organizationId },
  });
  const year = parsed.data.entryDate.getUTCFullYear();
  const entryNumber = `JE-${year}-${String(count + 1).padStart(5, "0")}`;

  const entry = await tx.journalEntry.create({
    data: {
      organizationId: ctx.organizationId,
      entryNumber,
      entryDate: parsed.data.entryDate,
      description: parsed.data.description,
      sourceType: parsed.data.sourceType,
      sourceId: parsed.data.sourceId ?? null,
      status: JournalStatus.POSTED,
      postedByUserId: ctx.userId,
      lines: {
        create: normalizedLines.map((line) => ({
          organizationId: ctx.organizationId,
          accountId: line.accountId,
          debitEtb: toPrismaDecimal(line.debit),
          creditEtb: toPrismaDecimal(line.credit),
          description: line.description,
          dimensionCustomerId: line.dimensionCustomerId,
          dimensionPayeeId: line.dimensionPayeeId,
        })),
      },
    },
    include: {
      lines: { include: { account: true } },
    },
  });

  await recordAuditEvent(tx, {
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    action: "accounting.journal_posted",
    entityType: "JournalEntry",
    entityId: entry.id,
    metadata: {
      entryNumber: entry.entryNumber,
      sourceType: entry.sourceType,
      totalEtb: totalDebits.toFixed(4),
    },
  });

  return entry;
}

export async function postJournalEntry(
  ctx: ActorContext,
  rawInput: z.input<typeof postJournalSchema>,
) {
  assertPermission(ctx, PERMISSIONS.ACCOUNTING_POST);
  return prisma.$transaction((tx) => postJournalEntryInTx(tx, ctx, rawInput));
}

export const reverseJournalSchema = z.object({
  journalEntryId: z.string().min(1),
  reversalDate: z.coerce.date().optional(),
  reason: z.string().trim().min(3, "Reversal reason is required").max(500),
});

export async function reverseJournalEntry(
  ctx: ActorContext,
  rawInput: z.input<typeof reverseJournalSchema>,
) {
  assertPermission(ctx, PERMISSIONS.ACCOUNTING_POST);

  const parsed = reverseJournalSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid reversal request", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const original = await tx.journalEntry.findFirst({
      where: {
        id: parsed.data.journalEntryId,
        organizationId: ctx.organizationId,
      },
      include: { lines: true },
    });

    if (!original) {
      throw new NotFoundError("Journal entry not found in this organization");
    }
    if (original.status === JournalStatus.REVERSED) {
      throw new ConflictError("Journal entry has already been reversed");
    }
    if (original.status !== JournalStatus.POSTED) {
      throw new ValidationError("Only POSTED journal entries can be reversed");
    }

    const reversalDate = parsed.data.reversalDate ?? new Date();
    const count = await tx.journalEntry.count({
      where: { organizationId: ctx.organizationId },
    });
    const year = reversalDate.getUTCFullYear();
    const entryNumber = `JE-${year}-${String(count + 1).padStart(5, "0")}`;

    const reversal = await tx.journalEntry.create({
      data: {
        organizationId: ctx.organizationId,
        entryNumber,
        entryDate: reversalDate,
        description: `Reversal of ${original.entryNumber}: ${parsed.data.reason}`,
        sourceType: "REVERSAL",
        sourceId: original.id,
        status: JournalStatus.POSTED,
        postedByUserId: ctx.userId,
        reversesEntryId: original.id,
        lines: {
          create: original.lines.map((line) => ({
            organizationId: ctx.organizationId,
            accountId: line.accountId,
            debitEtb: line.creditEtb,
            creditEtb: line.debitEtb,
            description: `Reversal: ${line.description ?? original.description}`,
            dimensionCustomerId: line.dimensionCustomerId,
            dimensionPayeeId: line.dimensionPayeeId,
          })),
        },
      },
      include: { lines: { include: { account: true } } },
    });

    await tx.journalEntry.update({
      where: { id: original.id },
      data: { status: JournalStatus.REVERSED },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "accounting.journal_reversed",
      entityType: "JournalEntry",
      entityId: reversal.id,
      metadata: {
        reversedEntryId: original.id,
        reversedEntryNumber: original.entryNumber,
        reason: parsed.data.reason,
      },
    });

    return reversal;
  });
}

export async function listJournalEntries(ctx: ActorContext, limit = 50) {
  assertPermission(ctx, PERMISSIONS.ACCOUNTING_READ);
  return prisma.journalEntry.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      postedBy: { select: { id: true, fullName: true } },
      lines: {
        include: { account: { select: { id: true, code: true, name: true, type: true } } },
      },
    },
    orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
    take: limit,
  });
}
