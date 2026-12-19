import { NextRequest } from "next/server";
import { getObsDb } from "@/lib/obs-db";
import { requireSuper } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { evaluateAllAlertRules } from "@/lib/observability/alerts";
import { opsJson } from "@/lib/observability/api-envelope";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const status = (req.nextUrl.searchParams.get("status") ?? "").trim();
  const db = getObsDb();

  let eventsWhere = "";
  const args: string[] = [];
  if (status && ["firing", "acknowledged", "resolved", "silenced"].includes(status)) {
    eventsWhere = "WHERE status = ?";
    args.push(status);
  }

  const events = db
    .prepare(`SELECT * FROM obs_alert_events ${eventsWhere} ORDER BY id DESC LIMIT 100`)
    .all(...args);

  const rules = db
    .prepare(`SELECT * FROM obs_alert_rules ORDER BY id ASC`)
    .all();

  const deliveries = db
    .prepare(`SELECT * FROM obs_notification_deliveries ORDER BY id DESC LIMIT 50`)
    .all();

  const firingCount = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM obs_alert_events WHERE status = 'firing'`)
      .get() as { c: number }
  ).c;

  const barkConfigured = Boolean(
    (process.env.BARK_DEVICE_KEY || getSetting("bark_device_key") || "").trim()
  );
  const barkEnabled =
    process.env.BARK_ENABLED === "true" || getSetting("bark_enabled") === "true";

  return opsJson(
    {
      firingCount,
      barkEnabled,
      barkConfigured,
      barkUrl: (process.env.BARK_URL || getSetting("bark_url") || "https://api.day.app").trim(),
      events,
      rules,
      deliveries,
    },
    {
      dataAsOf: new Date().toISOString(),
      source: "alert_engine",
      stale: false,
    }
  );
}

/** 手动触发一次规则评估 */
export async function POST() {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const summary = await evaluateAllAlertRules();
  return opsJson(
    { ok: true, summary },
    { dataAsOf: new Date().toISOString(), source: "alert_engine", stale: false }
  );
}
