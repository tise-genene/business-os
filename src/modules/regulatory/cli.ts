import { RegulatorySourceType, SourceVerificationStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { fetchAndIngestPublicTelegramChannel } from "./telegram-adapter";
import { fetchAndIngestWebSource } from "./web-adapter";

export async function runAllVerifiedMonitors() {
  const sources = await prisma.regulatorySource.findMany({
    where: {
      isActive: true,
      verificationStatus: SourceVerificationStatus.VERIFIED,
    },
    orderBy: { name: "asc" },
  });

  const summary: Array<{
    sourceId: string;
    name: string;
    sourceType: string;
    status: "SUCCEEDED" | "FAILED";
    itemsDiscovered?: number;
    itemsNew?: number;
    documentsDownloaded?: number;
    error?: string;
  }> = [];

  for (const source of sources) {
    try {
      if (source.sourceType === RegulatorySourceType.TELEGRAM_CHANNEL) {
        const res = await fetchAndIngestPublicTelegramChannel(source.id);
        summary.push({
          sourceId: source.id,
          name: source.name,
          sourceType: source.sourceType,
          status: "SUCCEEDED",
          itemsDiscovered: res.itemsDiscovered,
          itemsNew: res.itemsNew,
        });
      } else if (
        source.sourceType === RegulatorySourceType.WEBSITE ||
        source.sourceType === RegulatorySourceType.LEGAL_REPOSITORY
      ) {
        const res = await fetchAndIngestWebSource(source.id);
        summary.push({
          sourceId: source.id,
          name: source.name,
          sourceType: source.sourceType,
          status: "SUCCEEDED",
          itemsDiscovered: res.itemsDiscovered,
          itemsNew: res.itemsNew,
          documentsDownloaded: res.documentsDownloaded,
        });
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.warn("Regulatory source check failed", {
        sourceId: source.id,
        name: source.name,
        error: errorMsg,
      });
      summary.push({
        sourceId: source.id,
        name: source.name,
        sourceType: source.sourceType,
        status: "FAILED",
        error: errorMsg,
      });
    }
  }

  return summary;
}

if (require.main === module) {
  logger.info("Starting standalone regulatory monitor check");
  runAllVerifiedMonitors()
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      logger.error("Regulatory CLI fatal error", {
        error: err instanceof Error ? err.message : String(err),
      });
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
