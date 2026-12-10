import { z } from "zod";
import {
  CalendarPreference,
  IndustryType,
  LegalEntityType,
  TaxpayerCategory,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordAuditEvent } from "./audit";
import { ensureDefaultChartOfAccounts } from "@/modules/accounting/coa";
import { provisionDefaultExtensionsInTx } from "@/modules/extensions/service";
import {
  assertPermission,
  PERMISSIONS,
  SYSTEM_ROLES,
  type ActorContext,
} from "./permissions";

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Organization name is required").max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens only"),
  industry: z.nativeEnum(IndustryType).default(IndustryType.GENERAL_SERVICES),
  legalEntityType: z.nativeEnum(LegalEntityType).default(LegalEntityType.PLC),
  isWithholdingAgent: z.boolean().default(true),
  legalName: z.string().trim().max(160).optional(),
  tinNumber: z.string().trim().max(40).optional(),
  taxpayerCategory: z.nativeEnum(TaxpayerCategory).default(TaxpayerCategory.UNSPECIFIED),
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  industry: z.nativeEnum(IndustryType).optional(),
  legalEntityType: z.nativeEnum(LegalEntityType).optional(),
  isWithholdingAgent: z.boolean().optional(),
  legalName: z.string().trim().max(160).nullable().optional(),
  tinNumber: z.string().trim().max(40).nullable().optional(),
  taxpayerCategory: z.nativeEnum(TaxpayerCategory).optional(),
  fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
  calendarPreference: z.nativeEnum(CalendarPreference).optional(),
});

export const addMemberSchema = z.object({
  email: z.string().trim().email("Valid user email is required"),
  roleId: z.string().min(1, "Role is required"),
});

export const assignRoleSchema = z.object({
  membershipId: z.string().min(1),
  roleId: z.string().min(1),
});

export async function createOrganization(
  userId: string,
  rawInput: z.input<typeof createOrganizationSchema>,
  options?: { sessionId?: string },
) {
  const parsed = createOrganizationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid organization details", parsed.error.flatten());
  }

  const existingSlug = await prisma.organization.findUnique({
    where: { slug: parsed.data.slug },
  });
  if (existingSlug) {
    throw new ConflictError("An organization with this slug already exists.");
  }

  return prisma.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: {
        name: parsed.data.name,
        slug: parsed.data.slug,
        industry: parsed.data.industry,
        legalEntityType: parsed.data.legalEntityType,
        isWithholdingAgent: parsed.data.isWithholdingAgent,
        legalName: parsed.data.legalName ?? null,
        tinNumber: parsed.data.tinNumber ?? null,
        taxpayerCategory: parsed.data.taxpayerCategory,
      },
    });

    const createdRoles = await Promise.all(
      SYSTEM_ROLES.map((seed) =>
        tx.role.create({
          data: {
            organizationId: org.id,
            key: seed.key,
            name: seed.name,
            description: seed.description,
            permissions: seed.permissions,
            isSystem: true,
          },
        }),
      ),
    );

    const ownerRole = createdRoles.find((r) => r.key === "OWNER");
    if (!ownerRole) {
      throw new Error("Failed to seed OWNER role for organization");
    }

    const membership = await tx.membership.create({
      data: {
        organizationId: org.id,
        userId,
        roleId: ownerRole.id,
        status: "ACTIVE",
      },
    });

    await ensureDefaultChartOfAccounts(tx, org.id);
    await provisionDefaultExtensionsInTx(tx, org.id, org.industry);

    if (options?.sessionId) {
      await tx.session.update({
        where: { id: options.sessionId },
        data: { activeOrganizationId: org.id },
      });
    }

    await recordAuditEvent(tx, {
      organizationId: org.id,
      actorUserId: userId,
      action: "organization.created",
      entityType: "Organization",
      entityId: org.id,
      metadata: { name: org.name, slug: org.slug },
    });

    await recordAuditEvent(tx, {
      organizationId: org.id,
      actorUserId: userId,
      action: "member.role_assigned",
      entityType: "Membership",
      entityId: membership.id,
      metadata: { targetUserId: userId, roleKey: ownerRole.key },
    });

    return { organization: org, membership, roles: createdRoles };
  });
}

export async function listUserOrganizations(userId: string) {
  return prisma.membership.findMany({
    where: { userId, status: "ACTIVE" },
    include: {
      organization: true,
      role: true,
    },
    orderBy: { joinedAt: "asc" },
  });
}

export async function getOrganizationProfile(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.ORG_READ);
  const org = await prisma.organization.findUnique({
    where: { id: ctx.organizationId },
  });
  if (!org) {
    throw new NotFoundError("Organization not found");
  }
  return org;
}

export async function updateOrganizationProfile(
  ctx: ActorContext,
  rawInput: z.input<typeof updateOrganizationSchema>,
) {
  assertPermission(ctx, PERMISSIONS.ORG_UPDATE);

  const parsed = updateOrganizationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid organization update", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.organization.update({
      where: { id: ctx.organizationId },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.industry !== undefined ? { industry: parsed.data.industry } : {}),
        ...(parsed.data.legalEntityType !== undefined
          ? { legalEntityType: parsed.data.legalEntityType }
          : {}),
        ...(parsed.data.isWithholdingAgent !== undefined
          ? { isWithholdingAgent: parsed.data.isWithholdingAgent }
          : {}),
        ...(parsed.data.legalName !== undefined ? { legalName: parsed.data.legalName } : {}),
        ...(parsed.data.tinNumber !== undefined ? { tinNumber: parsed.data.tinNumber } : {}),
        ...(parsed.data.taxpayerCategory !== undefined
          ? { taxpayerCategory: parsed.data.taxpayerCategory }
          : {}),
        ...(parsed.data.fiscalYearStartMonth !== undefined
          ? { fiscalYearStartMonth: parsed.data.fiscalYearStartMonth }
          : {}),
        ...(parsed.data.calendarPreference !== undefined
          ? { calendarPreference: parsed.data.calendarPreference }
          : {}),
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "organization.updated",
      entityType: "Organization",
      entityId: ctx.organizationId,
      metadata: parsed.data as Record<string, unknown>,
    });

    return updated;
  });
}

export async function listOrganizationRoles(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.ORG_READ);
  return prisma.role.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { name: "asc" },
  });
}

export async function listOrganizationMembers(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.ORG_READ);
  return prisma.membership.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      user: { select: { id: true, email: true, fullName: true, isActive: true } },
      role: { select: { id: true, key: true, name: true, permissions: true } },
    },
    orderBy: { joinedAt: "asc" },
  });
}

export async function addMemberToOrganization(
  ctx: ActorContext,
  rawInput: z.input<typeof addMemberSchema>,
) {
  assertPermission(ctx, PERMISSIONS.ORG_MANAGE_MEMBERS);

  const parsed = addMemberSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid member input", parsed.error.flatten());
  }

  const email = parsed.data.email.toLowerCase();

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { email } });
    if (!user) {
      throw new NotFoundError(`No registered user found with email ${email}`);
    }

    // Tenant isolation: verify the target role belongs strictly to ctx.organizationId
    const role = await tx.role.findFirst({
      where: { id: parsed.data.roleId, organizationId: ctx.organizationId },
    });
    if (!role) {
      throw new NotFoundError("Role not found in this organization");
    }

    const existing = await tx.membership.findUnique({
      where: {
        organizationId_userId: {
          organizationId: ctx.organizationId,
          userId: user.id,
        },
      },
    });
    if (existing) {
      throw new ConflictError("User is already a member of this organization");
    }

    const membership = await tx.membership.create({
      data: {
        organizationId: ctx.organizationId,
        userId: user.id,
        roleId: role.id,
        status: "ACTIVE",
      },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
        role: { select: { id: true, key: true, name: true } },
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "member.added",
      entityType: "Membership",
      entityId: membership.id,
      metadata: {
        targetUserId: user.id,
        targetEmail: user.email,
        roleKey: role.key,
      },
    });

    return membership;
  });
}

export async function assignMemberRole(
  ctx: ActorContext,
  rawInput: z.input<typeof assignRoleSchema>,
) {
  assertPermission(ctx, PERMISSIONS.ORG_MANAGE_ROLES);

  const parsed = assignRoleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid role assignment", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    // Tenant isolation: fetch membership scoped strictly to ctx.organizationId
    const membership = await tx.membership.findFirst({
      where: {
        id: parsed.data.membershipId,
        organizationId: ctx.organizationId,
      },
      include: { role: true },
    });

    if (!membership) {
      throw new NotFoundError("Membership not found in this organization");
    }

    // Tenant isolation: verify target role also belongs strictly to ctx.organizationId
    const nextRole = await tx.role.findFirst({
      where: {
        id: parsed.data.roleId,
        organizationId: ctx.organizationId,
      },
    });

    if (!nextRole) {
      throw new NotFoundError("Role not found in this organization");
    }

    if (membership.role.key === "OWNER" && nextRole.key !== "OWNER") {
      const otherOwners = await tx.membership.count({
        where: {
          organizationId: ctx.organizationId,
          status: "ACTIVE",
          id: { not: membership.id },
          role: { key: "OWNER" },
        },
      });
      if (otherOwners === 0) {
        throw new ForbiddenError(
          "Cannot reassign the sole active owner of the organization.",
        );
      }
    }

    const updated = await tx.membership.update({
      where: { id: membership.id },
      data: { roleId: nextRole.id },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
        role: { select: { id: true, key: true, name: true } },
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "member.role_assigned",
      entityType: "Membership",
      entityId: membership.id,
      metadata: {
        targetUserId: membership.userId,
        previousRoleKey: membership.role.key,
        newRoleKey: nextRole.key,
      },
    });

    return updated;
  });
}
