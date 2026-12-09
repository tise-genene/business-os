import { RegulatorySourceType, SourceVerificationStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  classifyErrorSeverity,
  computeErrorFingerprint,
  newCorrelationId,
  runWithCorrelation,
} from "@/lib/observability";
import { fetchAndIngestPublicTelegramChannel } from "./telegram-adapter";
import { fetchAndIngestWebSource } from "./web-adapter";

export interface MonitorSourceResult {
  runId: string;
  sourceId: string;
  name: string;
  sourceType: string;
  status: "SUCCEEDED" | "FAILED";
  itemsDiscovered?: number;
  itemsNew?: number;
  documentsDownloaded?: number;
  severity?: string;
  fingerprint?: string;
  error?: string;
}

export async function runAllVerifiedMonitors(): Promise<MonitorSourceResult[]> {
  const runId = newCorrelationId("job");

  return runWithCorrelation({ correlationId: runId, route: "regulatory:monitor" }, async () => {
    const sources = await prisma.regulatorySource.findMany({
      where: {
        isActive: true,
        verificationStatus: SourceVerificationStatus.VERIFIED,
      },
      orderBy: { name: "asc" },
    });

    const summary: MonitorSourceResult[] = [];

    for (const source of sources) {
      try {
        if (source.sourceType === RegulatorySourceType.TELEGRAM_CHANNEL) {
          const res = await fetchAndIngestPublicTelegramChannel(source.id);
          summary.push({
            runId,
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
            runId,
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
        const fingerprint = computeErrorFingerprint(
          "JOB_SOURCE_FETCH_FAILED",
          errorMsg,
          "regulatory:monitor",
        );
        const severity = classifyErrorSeverity("INTERNAL_ERROR", 502);

        logger.warn("Regulatory source check failed", {
          runId,
          sourceId: source.id,
          name: source.name,
          severity,
          fingerprint,
          error: errorMsg,
        });

        summary.push({
          runId,
          sourceId: source.id,
          name: source.name,
          sourceType: source.sourceType,
          status: "FAILED",
          severity,
          fingerprint,
          error: errorMsg,
        });
      }
    }

    return summary;
  });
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
