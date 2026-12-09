import { beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { loginUser, registerUser, resolveSession } from "@/modules/identity/auth";
import {
  addMemberToOrganization,
  assignMemberRole,
  createOrganization,
  listOrganizationRoles,
} from "@/modules/identity/organization";
import { assertPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { resetTestDatabase } from "./helpers";

describe("Authentication and RBAC", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("registers a user with hashed password, logs in, and resolves session", async () => {
    const reg = await registerUser({
      email: "Founder@EaglePathway.et",
      password: "StrongPassword123!",
      fullName: "Dawit Mekonnen",
    });

    expect(reg.user.email).toBe("founder@eaglepathway.et");
    expect(reg.sessionToken.length).toBeGreaterThan(20);

    const session = await resolveSession(reg.sessionToken);
    expect(session).not.toBeNull();
    expect(session?.userId).toBe(reg.user.id);
    expect(session?.activeOrganizationId).toBeNull();

    await expect(
      loginUser({ email: "founder@eaglepathway.et", password: "WrongPassword" }),
    ).rejects.toThrow(UnauthorizedError);

    const login = await loginUser({
      email: "founder@eaglepathway.et",
      password: "StrongPassword123!",
    });
    expect(login.user.id).toBe(reg.user.id);
  });

  it("creates an organization, seeds system roles, assigns OWNER, and enforces permissions", async () => {
    const owner = await registerUser({
      email: "owner@eaglepathway.et",
      password: "StrongPassword123!",
      fullName: "Owner User",
    });

    const created = await createOrganization(
      owner.user.id,
      {
        name: "Eagle Pathway Education Services PLC",
        slug: "eagle-pathway",
      },
      { sessionId: owner.sessionId },
    );

    expect(created.roles.length).toBeGreaterThanOrEqual(5);

    const ownerSession = await resolveSession(owner.sessionToken);
    expect(ownerSession?.actorContext?.organizationId).toBe(created.organization.id);
    expect(ownerSession?.actorContext?.roleKey).toBe("OWNER");

    const ownerCtx = ownerSession!.actorContext!;
    expect(() => assertPermission(ownerCtx, PERMISSIONS.ORG_MANAGE_ROLES)).not.toThrow();

    // Register a second user and assign OPERATIONS_COORDINATOR role
    const opsUser = await registerUser({
      email: "ops@eaglepathway.et",
      password: "StrongPassword123!",
      fullName: "Ops Coordinator",
    });

    const roles = await listOrganizationRoles(ownerCtx);
    const opsRole = roles.find((r) => r.key === "OPERATIONS_COORDINATOR")!;
    const auditorRole = roles.find((r) => r.key === "AUDITOR")!;

    const membership = await addMemberToOrganization(ownerCtx, {
      email: "ops@eaglepathway.et",
      roleId: opsRole.id,
    });

    const opsLogin = await loginUser({
      email: "ops@eaglepathway.et",
      password: "StrongPassword123!",
    });
    const opsSession = await resolveSession(opsLogin.sessionToken);
    const opsCtx = opsSession!.actorContext!;

    // Ops Coordinator can read/write operations but cannot approve finances or manage roles
    expect(() => assertPermission(opsCtx, PERMISSIONS.OPERATIONS_WRITE)).not.toThrow();
    expect(() => assertPermission(opsCtx, PERMISSIONS.FINANCE_APPROVE)).toThrow(
      ForbiddenError,
    );
    expect(() => assertPermission(opsCtx, PERMISSIONS.ORG_MANAGE_ROLES)).toThrow(
      ForbiddenError,
    );

    // Owner reassigns Ops Coordinator to Auditor
    const updated = await assignMemberRole(ownerCtx, {
      membershipId: membership.id,
      roleId: auditorRole.id,
    });
    expect(updated.role.key).toBe("AUDITOR");
  });

  it("prevents reassigning the sole active OWNER of an organization", async () => {
    const owner = await registerUser({
      email: "sole-owner@eaglepathway.et",
      password: "StrongPassword123!",
      fullName: "Sole Owner",
    });
    const org = await createOrganization(
      owner.user.id,
      { name: "Eagle Org", slug: "eagle-org" },
      { sessionId: owner.sessionId },
    );
    const session = await resolveSession(owner.sessionToken);
    const auditorRole = org.roles.find((r) => r.key === "AUDITOR")!;

    await expect(
      assignMemberRole(session!.actorContext!, {
        membershipId: org.membership.id,
        roleId: auditorRole.id,
      }),
    ).rejects.toThrow(ForbiddenError);
  });
});
