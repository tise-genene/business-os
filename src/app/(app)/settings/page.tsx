import { prisma } from "@/lib/db";
import {
  getOrganizationPolicyValue,
  listTenantExtensions,
} from "@/modules/extensions/service";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { SettingsClient } from "./settings-client";

export default async function SettingsPage() {
  const actor = await requireServerActorContext();

  const canManageMembers = hasPermission(
    actor.permissions,
    PERMISSIONS.ORG_MANAGE_MEMBERS,
  );
  const canManageRoles = hasPermission(
    actor.permissions,
    PERMISSIONS.ORG_MANAGE_ROLES,
  );
  const canUpdateOrg = hasPermission(actor.permissions, PERMISSIONS.ORG_UPDATE);
  const canReadAudit = hasPermission(actor.permissions, PERMISSIONS.AUDIT_READ);

  const [
    organization,
    members,
    roles,
    auditEvents,
    extensions,
    minCashReserveEtb,
    dupBlockConfidence,
  ] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: actor.organizationId },
    }),
    prisma.membership.findMany({
      where: { organizationId: actor.organizationId },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
        role: { select: { id: true, key: true, name: true } },
      },
      orderBy: { joinedAt: "asc" },
    }),
    prisma.role.findMany({
      where: { organizationId: actor.organizationId },
      orderBy: { name: "asc" },
    }),
    canReadAudit
      ? prisma.auditEvent.findMany({
          where: { organizationId: actor.organizationId },
          include: { actor: { select: { email: true, fullName: true } } },
          orderBy: { createdAt: "desc" },
          take: 25,
        })
      : Promise.resolve([]),
    listTenantExtensions(actor),
    getOrganizationPolicyValue<string | number>(
      actor.organizationId,
      "finance.minimum_cash_reserve_etb",
      "0.00",
    ),
    getOrganizationPolicyValue<number>(
      actor.organizationId,
      "finance.duplicate_block_confidence",
      0.8,
    ),
  ]);

  return (
    <SettingsClient
      canUpdateOrg={canUpdateOrg}
      canManageMembers={canManageMembers}
      canManageRoles={canManageRoles}
      canReadAudit={canReadAudit}
      extensions={extensions.map((ext) => ({
        key: ext.key,
        name: ext.name,
        description: ext.description,
        isEnabled: ext.isEnabled,
      }))}
      initialPolicies={{
        minimumCashReserveEtb: String(minCashReserveEtb),
        duplicateBlockConfidence: String(dupBlockConfidence),
      }}
      organization={{
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        industry: organization.industry,
        legalEntityType: organization.legalEntityType,
        isWithholdingAgent: organization.isWithholdingAgent,
        legalName: organization.legalName ?? "",
        tinNumber: organization.tinNumber ?? "",
        taxpayerCategory: organization.taxpayerCategory,
      }}
      members={members.map((m) => ({
        id: m.id,
        userId: m.user.id,
        fullName: m.user.fullName,
        email: m.user.email,
        roleId: m.role.id,
        roleName: m.role.name,
        status: m.status,
      }))}
      roles={roles.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
      }))}
      auditEvents={auditEvents.map((e) => ({
        id: e.id,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        actorName: e.actor?.fullName ?? "System",
        createdAt: e.createdAt.toISOString(),
      }))}
    />
  );
}
