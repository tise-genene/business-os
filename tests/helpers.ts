import { prisma } from "@/lib/db";

export async function resetTestDatabase(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL ?? "";
  if (!dbUrl.includes("eagle_pathway_test")) {
    throw new Error(
      `Refusing to truncate non-test database: ${dbUrl}. Set DATABASE_URL to eagle_pathway_test.`,
    );
  }

  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "InventoryMovement",
      "CatalogItem",
      "OrganizationPolicy",
      "TenantExtension",
      "CopilotProposedAction",
      "CopilotMessage",
      "CopilotSession",
      "RegulatoryAlert",
      "TaxPeriod",
      "TaxRule",
      "LegalProvision",
      "RegulatoryDocument",
      "IngestedAnnouncement",
      "SourceCheckRun",
      "RegulatorySource",
      "JournalEntryLine",
      "JournalEntry",
      "InboxTransaction",
      "Expense",
      "PayeeAccrual",
      "PaymentAllocation",
      "Payment",
      "CustomerInvoice",
      "CashAccount",
      "Account",
      "DeliveryRecord",
      "Contract",
      "PayoutPolicy",
      "Payee",
      "Customer",
      "AuditEvent",
      "Session",
      "Membership",
      "Role",
      "Organization",
      "User"
    CASCADE;
  `);
}
