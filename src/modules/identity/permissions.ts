import { ForbiddenError } from "@/lib/errors";

export const PERMISSIONS = {
  ORG_READ: "org:read",
  ORG_UPDATE: "org:update",
  ORG_MANAGE_MEMBERS: "org:manage_members",
  ORG_MANAGE_ROLES: "org:manage_roles",
  AUDIT_READ: "audit:read",
  OPERATIONS_READ: "operations:read",
  OPERATIONS_WRITE: "operations:write",
  FINANCE_READ: "finance:read",
  FINANCE_WRITE: "finance:write",
  FINANCE_APPROVE: "finance:approve",
  ACCOUNTING_READ: "accounting:read",
  ACCOUNTING_POST: "accounting:post",
  REGULATORY_READ: "regulatory:read",
  REGULATORY_MANAGE_SOURCES: "regulatory:manage_sources",
  REGULATORY_REVIEW: "regulatory:review",
  REGULATORY_APPROVE: "regulatory:approve",
  COPILOT_QUERY: "copilot:query",
  COPILOT_PROPOSE: "copilot:propose",
  COPILOT_APPROVE: "copilot:approve",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: Permission[] = Object.values(PERMISSIONS);

export interface SystemRoleSeed {
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
}

export const SYSTEM_ROLES: SystemRoleSeed[] = [
  {
    key: "OWNER",
    name: "Owner / Founder",
    description: "Full administrative, financial, accounting, and regulatory approval authority.",
    permissions: ALL_PERMISSIONS,
  },
  {
    key: "FINANCE_MANAGER",
    name: "Finance Manager",
    description:
      "Manages invoicing, receivables, contractor/staff payouts, expenses, ledger posting, and tax periods.",
    permissions: [
      PERMISSIONS.ORG_READ,
      PERMISSIONS.AUDIT_READ,
      PERMISSIONS.OPERATIONS_READ,
      PERMISSIONS.FINANCE_READ,
      PERMISSIONS.FINANCE_WRITE,
      PERMISSIONS.FINANCE_APPROVE,
      PERMISSIONS.ACCOUNTING_READ,
      PERMISSIONS.ACCOUNTING_POST,
      PERMISSIONS.REGULATORY_READ,
      PERMISSIONS.COPILOT_QUERY,
      PERMISSIONS.COPILOT_PROPOSE,
    ],
  },
  {
    key: "OPERATIONS_COORDINATOR",
    name: "Operations Coordinator",
    description:
      "Manages customers, suppliers/team, products/services catalog, contracts, and delivery/fulfillment.",
    permissions: [
      PERMISSIONS.ORG_READ,
      PERMISSIONS.OPERATIONS_READ,
      PERMISSIONS.OPERATIONS_WRITE,
      PERMISSIONS.REGULATORY_READ,
      PERMISSIONS.COPILOT_QUERY,
    ],
  },
  {
    key: "REGULATORY_REVIEWER",
    name: "Regulatory Reviewer",
    description: "Verifies official Ethiopian regulatory sources and approves legal/tax rules.",
    permissions: [
      PERMISSIONS.ORG_READ,
      PERMISSIONS.AUDIT_READ,
      PERMISSIONS.REGULATORY_READ,
      PERMISSIONS.REGULATORY_MANAGE_SOURCES,
      PERMISSIONS.REGULATORY_REVIEW,
      PERMISSIONS.REGULATORY_APPROVE,
      PERMISSIONS.COPILOT_QUERY,
    ],
  },
  {
    key: "AUDITOR",
    name: "Read-Only Auditor",
    description: "Read-only inspection of financials, general ledger, regulatory provenance, and audit events.",
    permissions: [
      PERMISSIONS.ORG_READ,
      PERMISSIONS.AUDIT_READ,
      PERMISSIONS.OPERATIONS_READ,
      PERMISSIONS.FINANCE_READ,
      PERMISSIONS.ACCOUNTING_READ,
      PERMISSIONS.REGULATORY_READ,
    ],
  },
];

export interface ActorContext {
  userId: string;
  email: string;
  fullName: string;
  sessionId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  roleKey: string;
  roleName: string;
  permissions: readonly string[];
}

export function hasPermission(
  permissions: readonly string[],
  required: Permission,
): boolean {
  return permissions.includes(required);
}

export function assertPermission(
  ctx: Pick<ActorContext, "permissions">,
  required: Permission,
): void {
  if (!hasPermission(ctx.permissions, required)) {
    throw new ForbiddenError(`Missing required permission: ${required}`);
  }
}
