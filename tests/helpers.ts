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
      "RegulatoryDocument",
      "IngestedAnnouncement",
      "SourceCheckRun",
      "RegulatorySource",
      "AuditEvent",
      "Session",
      "Membership",
      "Role",
      "Organization",
      "User"
    CASCADE;
  `);
}
