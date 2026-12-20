import { NextRequest } from "next/server";
import { requireSuper } from "@/lib/auth";
import { opsJson } from "@/lib/observability/api-envelope";
import { analytics, sessionTrail } from "@/lib/observability/analytics";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  const sp = req.nextUrl.searchParams;
  const session = sp.get("session");
  if (session)
    return opsJson(sessionTrail(session.slice(0, 80)), {
      source: "session",
      dataAsOf: new Date().toISOString(),
      stale: false,
    });
  const data = analytics(sp);
  return opsJson(data, { source: "first_party_events", dataAsOf: data.latest, stale: false });
}
