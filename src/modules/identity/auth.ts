import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "@/lib/crypto";
import {
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { recordAuditEvent } from "./audit";
import type { ActorContext } from "./permissions";

const SESSION_TTL_DAYS = 14;

export const registerSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(254),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
  fullName: z.string().trim().min(2, "Full name is required").max(120),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

export interface SessionInfo {
  userId: string;
  email: string;
  fullName: string;
  sessionId: string;
  activeOrganizationId: string | null;
  actorContext: ActorContext | null;
}

function getSessionExpiry(): Date {
  return new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export async function registerUser(
  rawInput: z.infer<typeof registerSchema>,
  meta?: { ipAddress?: string | null; userAgent?: string | null },
) {
  const parsed = registerSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid registration details", parsed.error.flatten());
  }

  const email = parsed.data.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new ConflictError("An account with this email already exists.");
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = getSessionExpiry();

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        fullName: parsed.data.fullName,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        createdAt: true,
      },
    });

    const session = await tx.session.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: user.id,
      action: "user.registered",
      entityType: "User",
      entityId: user.id,
      metadata: { email: user.email },
      ipAddress: meta?.ipAddress ?? null,
    });

    return { user, sessionId: session.id };
  });

  return {
    user: result.user,
    sessionId: result.sessionId,
    sessionToken: rawToken,
    expiresAt,
  };
}

export async function loginUser(
  rawInput: z.infer<typeof loginSchema>,
  meta?: { ipAddress?: string | null; userAgent?: string | null },
) {
  const parsed = loginSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid login credentials", parsed.error.flatten());
  }

  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email },
    include: {
      memberships: {
        where: { status: "ACTIVE" },
        orderBy: { joinedAt: "asc" },
        take: 1,
      },
    },
  });

  if (!user) {
    throw new UnauthorizedError("Invalid email or password.");
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError("Invalid email or password.");
  }

  if (!user.isActive) {
    throw new ForbiddenError("This user account has been deactivated.");
  }

  const defaultOrgId = user.memberships[0]?.organizationId ?? null;
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = getSessionExpiry();

  const session = await prisma.$transaction(async (tx) => {
    const created = await tx.session.create({
      data: {
        userId: user.id,
        tokenHash,
        activeOrganizationId: defaultOrgId,
        expiresAt,
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: defaultOrgId,
      actorUserId: user.id,
      action: "user.logged_in",
      entityType: "Session",
      entityId: created.id,
      metadata: { email: user.email },
      ipAddress: meta?.ipAddress ?? null,
    });

    return created;
  });

  return {
    user: { id: user.id, email: user.email, fullName: user.fullName },
    sessionId: session.id,
    sessionToken: rawToken,
    activeOrganizationId: defaultOrgId,
    expiresAt,
  };
}

export async function logoutSession(rawToken: string): Promise<void> {
  const tokenHash = hashSessionToken(rawToken);
  const existing = await prisma.session.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, activeOrganizationId: true },
  });

  if (!existing) {
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.session.deleteMany({ where: { id: existing.id } });
    await recordAuditEvent(tx, {
      organizationId: existing.activeOrganizationId,
      actorUserId: existing.userId,
      action: "user.logged_out",
      entityType: "Session",
      entityId: existing.id,
      metadata: {},
    });
  });
}

export async function resolveSession(rawToken: string): Promise<SessionInfo | null> {
  if (!rawToken) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: { id: true, email: true, fullName: true, isActive: true },
      },
    },
  });

  if (!session || !session.user.isActive || session.expiresAt <= new Date()) {
    return null;
  }

  let actorContext: ActorContext | null = null;
  if (session.activeOrganizationId) {
    const membership = await prisma.membership.findUnique({
      where: {
        organizationId_userId: {
          organizationId: session.activeOrganizationId,
          userId: session.userId,
        },
      },
      include: {
        organization: true,
        role: true,
      },
    });

    if (membership && membership.status === "ACTIVE") {
      actorContext = {
        userId: session.user.id,
        email: session.user.email,
        fullName: session.user.fullName,
        sessionId: session.id,
        organizationId: membership.organization.id,
        organizationName: membership.organization.name,
        organizationSlug: membership.organization.slug,
        roleKey: membership.role.key,
        roleName: membership.role.name,
        permissions: membership.role.permissions,
      };
    }
  }

  return {
    userId: session.user.id,
    email: session.user.email,
    fullName: session.user.fullName,
    sessionId: session.id,
    activeOrganizationId: actorContext?.organizationId ?? null,
    actorContext,
  };
}

export async function switchActiveOrganization(
  userId: string,
  sessionId: string,
  organizationId: string,
) {
  const membership = await prisma.membership.findUnique({
    where: {
      organizationId_userId: {
        organizationId,
        userId,
      },
    },
    include: {
      organization: true,
      role: true,
    },
  });

  if (!membership || membership.status !== "ACTIVE") {
    throw new ForbiddenError("You do not have active membership in this organization.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.session.update({
      where: { id: sessionId },
      data: { activeOrganizationId: organizationId },
    });

    await recordAuditEvent(tx, {
      organizationId,
      actorUserId: userId,
      action: "session.organization_switched",
      entityType: "Organization",
      entityId: organizationId,
      metadata: { organizationName: membership.organization.name },
    });
  });

  return membership.organization;
}
