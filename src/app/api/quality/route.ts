import { NextResponse } from "next/server";
import { withApiObservability } from "@/lib/http";
import { requireApiActorContext } from "@/modules/identity/request-context";
import { runDataQualityMonitor } from "@/modules/quality/monitor";

export const GET = withApiObservability("api/quality:GET", async () => {
  const ctx = await requireApiActorContext();
  const report = await runDataQualityMonitor(ctx);
  return NextResponse.json({ report });
});
