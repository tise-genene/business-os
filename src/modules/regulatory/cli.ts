import { RegulatorySourceType, SourceVerificationStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { fetchAndIngestPublicTelegramChannel } from "./telegram-adapter";

async function main() {
  logger.info("Starting standalone regulatory monitor check");

  const sources = await prisma.regulatorySource.findMany({
    where: {
      isActive: true,
      verificationStatus: SourceVerificationStatus.VERIFIED,
      sourceType: RegulatorySourceType.TELEGRAM_CHANNEL,
    },
  });

  if (sources.length === 0) {
    logger.info("No active VERIFIED Telegram channels configured for automated polling.");
    return;
  }

  for (const source of sources) {
    try {
      const result = await fetchAndIngestPublicTelegramChannel(source.id);
      logger.info("Completed Telegram source check", {
        sourceId: source.id,
        name: source.name,
        ...result,
      });
    } catch (err) {
      logger.error("Telegram source check failed", {
        sourceId: source.id,
        name: source.name,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

main()
  .catch((err) => {
    logger.error("Regulatory CLI fatal error", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
