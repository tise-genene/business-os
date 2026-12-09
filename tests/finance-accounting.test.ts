import { beforeEach, describe, expect, it } from "vitest";
import {
  BillingModel,
  CustomerType,
  PayeeType,
  PaymentMethod,
  PayoutCalculationType,
} from "@prisma/client";
import { ConflictError, ValidationError } from "@/lib/errors";
import { listAccounts } from "@/modules/accounting/coa";
import {
  postJournalEntry,
  reverseJournalEntry,
} from "@/modules/accounting/journal";
import { getFinancialStatements } from "@/modules/accounting/reports";
import {
  getExecutiveMetrics,
  listCashAccounts,
  payPayeeAccrual,
  recordExpense,
  recordPayment,
} from "@/modules/finance/service";
import { registerUser, resolveSession } from "@/modules/identity/auth";
import { createOrganization } from "@/modules/identity/organization";
import {
  completeDelivery,
  createContract,
  createCustomer,
  createPayee,
  createPayoutPolicy,
  scheduleDelivery,
} from "@/modules/operations/service";
import { resetTestDatabase } from "./helpers";

describe("Operations, Commercial Finance, and Double-Entry Accounting", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  async function setupOrg() {
    const owner = await registerUser({
      email: "cfo@abyssinia.et",
      password: "Password123!",
      fullName: "CFO",
    });
    await createOrganization(
      owner.user.id,
      {
        name: "Abyssinia Consulting PLC",
        slug: "abyssinia-fin",
        industry: "CONSULTING_AGENCY",
      },
      { sessionId: owner.sessionId },
    );
    const ctx = (await resolveSession(owner.sessionToken))!.actorContext!;
    return ctx;
  }

  it("rejects unbalanced journals and supports immutable reversing entries", async () => {
    const ctx = await setupOrg();
    const accounts = await listAccounts(ctx);
    const cash = accounts.find((a) => a.systemRole === "BANK_DEFAULT")!;
    const equity = accounts.find((a) => a.systemRole === "EQUITY_CAPITAL")!;

    await expect(
      postJournalEntry(ctx, {
        entryDate: new Date("2026-10-01"),
        description: "Unbalanced test",
        lines: [
          { accountId: cash.id, debitEtb: "1000", creditEtb: "0" },
          { accountId: equity.id, debitEtb: "0", creditEtb: "900" },
        ],
      }),
    ).rejects.toThrow(ValidationError);

    const posted = await postJournalEntry(ctx, {
      entryDate: new Date("2026-10-01"),
      description: "Owner capital injection",
      lines: [
        { accountId: cash.id, debitEtb: "50000", creditEtb: "0" },
        { accountId: equity.id, debitEtb: "0", creditEtb: "50000" },
      ],
    });

    await reverseJournalEntry(ctx, {
      journalEntryId: posted.id,
      reason: "Recorded in wrong period",
    });

    await expect(
      reverseJournalEntry(ctx, {
        journalEntryId: posted.id,
        reason: "Duplicate reversal",
      }),
    ).rejects.toThrow(ConflictError);

    const statements = await getFinancialStatements(ctx);
    expect(statements.trialBalance.isBalanced).toBe(true);
    expect(statements.balanceSheet.totalAssets).toBe("0.00");
    expect(statements.balanceSheet.isBalanced).toBe(true);
  });

  it("enforces Cash != Revenue, duplicate payment protection, payout splits, and balanced statements across any business", async () => {
    const ctx = await setupOrg();
    const cashAccounts = await listCashAccounts(ctx);
    const cashAccount = cashAccounts[0]!;
    const accounts = await listAccounts(ctx);
    const rentAcc = accounts.find((a) => a.systemRole === "RENT_EXPENSE")!;

    const customer = await createCustomer(ctx, {
      name: "Blue Nile Logistics PLC",
      customerType: CustomerType.BUSINESS,
      phone: "+251911000111",
    });
    const contractor = await createPayee(ctx, {
      fullName: "Samuel Bekele",
      payeeType: PayeeType.CONTRACTOR,
      roleTitle: "Senior ERP Consultant",
      phone: "+251922000222",
    });

    // 1. Collect 20,000 ETB advance deposit -> Cash increases, Revenue MUST stay 0.00!
    await recordPayment(ctx, {
      idempotencyKey: "pay-advance-001",
      cashAccountId: cashAccount.id,
      customerId: customer.id,
      amountEtb: "20000",
      receivedAt: new Date("2026-10-05"),
      paymentMethod: PaymentMethod.BANK_TRANSFER,
    });

    // Duplicate idempotencyKey must be rejected
    await expect(
      recordPayment(ctx, {
        idempotencyKey: "pay-advance-001",
        cashAccountId: cashAccount.id,
        customerId: customer.id,
        amountEtb: "20000",
        receivedAt: new Date("2026-10-05"),
        paymentMethod: PaymentMethod.BANK_TRANSFER,
      }),
    ).rejects.toThrow(ConflictError);

    let metrics = await getExecutiveMetrics(ctx);
    expect(metrics.cashPositionEtb).toBe("20000.00");
    expect(metrics.cashCollectedEtb).toBe("20000.00");
    expect(metrics.unearnedRevenueEtb).toBe("20000.00");
    expect(metrics.revenueEarnedEtb).toBe("0.00");

    // 2. Effective-dated payout policy (30% company margin / 70% contractor share)
    const policy = await createPayoutPolicy(ctx, {
      name: "Consultant 30/70 Split",
      calculationType: PayoutCalculationType.PERCENTAGE_SPLIT,
      companySharePercent: "30",
      payeeSharePercent: "70",
      effectiveFrom: new Date("2026-10-01"),
    });

    const contract = await createContract(ctx, {
      customerId: customer.id,
      payeeId: contractor.id,
      payoutPolicyId: policy.id,
      title: "Supply Chain Audit Retainer",
      unitLabel: "Sprint",
      unitPriceEtb: "1000",
      billingModel: BillingModel.PREPAID_DEFERRED,
      effectiveFrom: new Date("2026-10-01"),
    });

    // 3. Complete 1 delivery sprint -> recognizes 1,000 revenue, 700 contractor payable, 300 company margin
    const delivery = await scheduleDelivery(ctx, {
      contractId: contract.id,
      scheduledDate: new Date("2026-10-10T14:00:00Z"),
      quantity: "1",
    });

    const completed = await completeDelivery(ctx, {
      deliveryId: delivery.id,
      delivered: true,
    });

    expect(completed.accrual?.companyMarginEtb.toFixed(2)).toBe("300.00");
    expect(completed.accrual?.payableEtb.toFixed(2)).toBe("700.00");

    metrics = await getExecutiveMetrics(ctx);
    expect(metrics.revenueEarnedEtb).toBe("1000.00");
    expect(metrics.unearnedRevenueEtb).toBe("19000.00");
    expect(metrics.accruedPayablesEtb).toBe("700.00");
    expect(metrics.companyMarginEtb).toBe("300.00");

    // 4. Pay contractor (700 ETB) and record 200 ETB office expense -> Net Profit = 1000 - 700 - 200 = 100.00
    await payPayeeAccrual(ctx, {
      accrualId: completed.accrual!.id,
      cashAccountId: cashAccount.id,
      whtWithheldEtb: "0",
    });

    await recordExpense(ctx, {
      vendorName: "Ethio Telecom",
      categoryAccountId: rentAcc.id,
      cashAccountId: cashAccount.id,
      expenseDate: new Date("2026-10-11"),
      description: "Office internet",
      amountEtb: "200",
    });

    metrics = await getExecutiveMetrics(ctx);
    expect(metrics.accruedPayablesEtb).toBe("0.00");
    expect(metrics.operatingExpensesEtb).toBe("200.00");
    expect(metrics.netProfitEtb).toBe("100.00");
    expect(metrics.cashPositionEtb).toBe("19100.00");

    const statements = await getFinancialStatements(ctx);
    expect(statements.trialBalance.isBalanced).toBe(true);
    expect(statements.balanceSheet.isBalanced).toBe(true);
  });
});
