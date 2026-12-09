import { beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import {
  registerUser,
  resolveSession,
  switchActiveOrganization,
} from "@/modules/identity/auth";
import { listAuditEvents } from "@/modules/identity/audit";
import {
  assignMemberRole,
  createOrganization,
  getOrganizationProfile,
  listOrganizationMembers,
} from "@/modules/identity/organization";
import { resetTestDatabase } from "./helpers";

describe("Multi-Tenant Isolation", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("blocks cross-tenant role assignment, membership tampering, and organization switching", async () => {
    const alice = await registerUser({
      email: "alice@eagle.et",
      password: "Password123!",
      fullName: "Alice",
    });
    const bob = await registerUser({
      email: "bob@other.et",
      password: "Password123!",
      fullName: "Bob",
    });

    const orgA = await createOrganization(
      alice.user.id,
      { name: "Eagle Pathway PLC", slug: "eagle-a" },
      { sessionId: alice.sessionId },
    );
    const orgB = await createOrganization(
      bob.user.id,
      { name: "Other School PLC", slug: "other-b" },
      { sessionId: bob.sessionId },
    );

    const aliceCtx = (await resolveSession(alice.sessionToken))!.actorContext!;
    const bobCtx = (await resolveSession(bob.sessionToken))!.actorContext!;

    // Bob cannot switch his session to Eagle Pathway PLC
    await expect(
      switchActiveOrganization(bob.user.id, bob.sessionId, orgA.organization.id),
    ).rejects.toThrow(ForbiddenError);

    // Alice cannot assign a role from Org B to a member in Org A
    const orgBRole = orgB.roles.find((r) => r.key === "AUDITOR")!;
    await expect(
      assignMemberRole(aliceCtx, {
        membershipId: orgA.membership.id,
        roleId: orgBRole.id,
      }),
    ).rejects.toThrow(NotFoundError);

    // Bob cannot assign a role to Alice's membership in Org A
    const bobOrgRole = orgB.roles.find((r) => r.key === "OWNER")!;
    await expect(
      assignMemberRole(bobCtx, {
        membershipId: orgA.membership.id,
        roleId: bobOrgRole.id,
      }),
    ).rejects.toThrow(NotFoundError);

    // Scoped reads only return own organization data
    const orgAProfile = await getOrganizationProfile(aliceCtx);
    const orgBProfile = await getOrganizationProfile(bobCtx);
    expect(orgAProfile.id).toBe(orgA.organization.id);
    expect(orgBProfile.id).toBe(orgB.organization.id);

    const aliceMembers = await listOrganizationMembers(aliceCtx);
    expect(aliceMembers).toHaveLength(1);
    expect(aliceMembers[0]?.userId).toBe(alice.user.id);

    const bobAudits = await listAuditEvents(bobCtx);
    expect(bobAudits.every((e) => e.organizationId === orgB.organization.id)).toBe(
      true,
    );
  });
});
