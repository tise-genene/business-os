import {
  AuthorityLevel,
  Jurisdiction,
  RegulatorySourceType,
  SourceVerificationStatus,
  WhtComplianceStatus,
} from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { listCashAccounts, recordExpense } from "@/modules/finance/service";
import { registerUser, resolveSession } from "@/modules/identity/auth";
import { createOrganization } from "@/modules/identity/organization";
import { ingestToInbox } from "@/modules/inbox/service";
import { runDataQualityMonitor } from "@/modules/quality/monitor";
import { resetTestDatabase } from "./helpers";

describe("Continuous Data Quality & Integrity Monitoring", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("detects duplicate transactions, missing references, unmatched bank items, stale regulatory sources, and WHT/cash anomalies", async () => {
    const owner = await registerUser({
      email: "dq-owner@company.et",
      password: "Password123!",
      fullName: "Quality Lead",
    });
    await createOrganization(
      owner.user.id,
      { name: "Quality Monitor PLC", slug: "quality-monitor" },
      { sessionId: owner.sessionId },
    );
    const ctx = (await resolveSession(owner.sessionToken))!.actorContext!;

    // Clean newly created org has 0 findings
    const cleanReport = await runDataQualityMonitor(ctx);
    expect(cleanReport.overallStatus).toBe("HEALTHY");
    expect(cleanReport.totalFindings).toBe(0);

    const accounts = await prisma.account.findMany({
      where: { organizationId: ctx.organizationId },
    });
    const rentAcc = accounts.find((a) => a.systemRole === "RENT_EXPENSE")!;
    const cashId = (await listCashAccounts(ctx))[0]!.id;

    // 1 & 3 & 6: Record two identical ETB 25,000 expenses within 24h WITHOUT receipt references + with WHT compliance gap
    await recordExpense(ctx, {
      vendorName: "Repeated Supplier Ltd",
      description: "Consulting invoice 1",
      amountEtb: "25000",
      categoryAccountId: rentAcc.id,
      cashAccountId: cashId,
      expenseDate: new Date("2026-12-08"),
      whtComplianceStatus: WhtComplianceStatus.PAID_GROSS_WHT_GAP,
    });
    await recordExpense(ctx, {
      vendorName: "Repeated Supplier Ltd",
      description: "Consulting invoice 2",
      amountEtb: "25000",
      categoryAccountId: rentAcc.id,
      cashAccountId: cashId,
      expenseDate: new Date("2026-12-08"),
    });

    // 4: Ingest unmatched bank SMS left in PENDING_REVIEW
    await ingestToInbox(ctx, {
      rawText:
        "Dear Customer, You have transfered ETB 3,500.00 to Mystery Recipient on 09/12/2026. Ref: FT26343DQ1",
    });

    // 5: Register stale VERIFIED source (last check 30 days ago, frequency 60 min)
    await prisma.regulatorySource.create({
      data: {
        name: "Stale MoR Feed",
        organizationName: "Ministry of Revenue",
        sourceType: RegulatorySourceType.WEBSITE,
        officialWebsiteUrl: "https://mor.gov.et/",
        jurisdiction: Jurisdiction.FEDERAL,
        topics: ["VAT"],
        authorityLevel: AuthorityLevel.REVENUE_AUTHORITY,
        verificationStatus: SourceVerificationStatus.VERIFIED,
        monitoringFrequencyMinutes: 60,
        lastSuccessfulCheckAt: new Date("2026-11-01T00:00:00Z"),
      },
    });

    const dirtyReport = await runDataQualityMonitor(ctx, new Date("2026-12-09T12:00:00Z"));
    expect(dirtyReport.overallStatus).toBe("WARNING");
    const categories = dirtyReport.findings.map((f) => f.category);
    expect(categories).toContain("DUPLICATE_TRANSACTIONS");
    expect(categories).toContain("MISSING_REFERENCES");
    expect(categories).toContain("UNMATCHED_BANK_ITEMS");
    expect(categories).toContain("STALE_REGULATORY_KNOWLEDGE");
    expect(categories).toContain("SUSPICIOUS_INCONSISTENCIES");
  });
});
