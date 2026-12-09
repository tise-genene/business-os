import { prisma } from "../src/lib/db";
import { seedInitialRegulatorySources } from "../src/modules/regulatory/registry";

async function main() {
  await seedInitialRegulatorySources();
  console.log("Seeded initial Ethiopian regulatory source registry.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
