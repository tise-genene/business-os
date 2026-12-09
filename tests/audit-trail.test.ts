import { beforeEach, describe, expect, it } from "vitest";
import { registerUser, resolveSession } from "@/modules/identity/auth";
import { listAuditEvents } from "@/modules/identity/audit";
import {
  createOrganization,
  updateOrganizationProfile,
} from "@/modules/identity/organization";
import { resetTestDatabase } from "./helpers";

describe("Audit Trail Infrastructure", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("records immutable audit events for organization creation and profile updates", async () => {
    const user = await registerUser({
      email: "audit@eaglepathway.et",
      password: "StrongPassword123!",
      fullName: "Audit User",
    });

    await createOrganization(
      user.user.id,
      { name: "Eagle Pathway", slug: "eagle-audit" },
      { sessionId: user.sessionId },
    );

    const ctx = (await resolveSession(user.sessionToken))!.actorContext!;

    await updateOrganizationProfile(ctx, {
      tinNumber: "0012345678",
      taxpayerCategory: "VAT_REGISTERED",
    });

    const events = await listAuditEvents(ctx);
    const actions = events.map((e) => e.action);

    expect(actions).toContain("organization.created");
    expect(actions).toContain("member.role_assigned");
    expect(actions).toContain("organization.updated");
  });
});
