import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { handleRouteError } from "@/lib/http";
import { switchActiveOrganization } from "@/modules/identity/auth";
import { requireApiSession } from "@/modules/identity/request-context";

const switchSchema = z.object({
  organizationId: z.string().min(1),
});

export async function POST(request: NextRequest) {
  try {
    const session = await requireApiSession();
    const body = await request.json();
    const parsed = switchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError("organizationId is required");
    }
    const org = await switchActiveOrganization(
      session.userId,
      session.sessionId,
      parsed.data.organizationId,
    );
    return NextResponse.json({ organization: org });
  } catch (err) {
    return handleRouteError(err);
  }
}
