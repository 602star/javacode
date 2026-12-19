import { NextRequest } from "next/server";
import { getObsDb } from "@/lib/obs-db";
import { requireSuper } from "@/lib/auth";
import {
  COUNTRY_LABELS,
  getBotExcludedTotal,
} from "@/lib/observability/traffic";
import { opsJson, parseRangeMs } from "@/lib/observability/api-envelope";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const { range, sinceIso } = parseRangeMs(req.nextUrl.searchParams.get("range"), "24h");
  const db = getObsDb();

  // PV 与会话数
  const sumRow = db
    .prepare(
      `SELECT COALESCE(SUM(pv), 0) AS pv, COALESCE(SUM(session_starts), 0) AS sessions
       FROM obs_traffic_buckets
       WHERE granularity = 'hour' AND bucket_at >= ?`
    )
    .get(sinceIso) as { pv: number; sessions: number };

  // 窗口内去重 UV（绝不把各小时 UV 简单相加）
  const uvRow = db
    .prepare(`SELECT COUNT(*) AS uv FROM obs_visitor_seen WHERE last_seen_at >= ?`)
    .get(sinceIso) as { uv: number };

  const newVisitorsRow = db
    .prepare(`SELECT COUNT(*) AS c FROM obs_visitor_seen WHERE first_seen_at >= ?`)
    .get(sinceIso) as { c: number };

  const loggedInRow = db
    .prepare(
      `SELECT COUNT(*) AS c FROM obs_visitor_seen WHERE last_seen_at >= ? AND is_logged_in = 1`
    )
    .get(sinceIso) as { c: number };

  // 近 5 分钟 / 近 30 分钟活跃访客（窗口活跃口径，非 WebSocket 实时连接）
  const since5m = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const since30m = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const active5m = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM obs_visitor_seen WHERE last_seen_at >= ?`)
      .get(since5m) as { c: number }
  ).c;
  const active30m = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM obs_visitor_seen WHERE last_seen_at >= ?`)
      .get(since30m) as { c: number }
  ).c;

  // 时序趋势（24h 内按小时，7d/30d 按天聚合）
  const byDay = range === "7d" || range === "30d";
  const trendRows = db
    .prepare(
      byDay
        ? `SELECT substr(bucket_at, 1, 10) AS bucket, SUM(pv) AS pv, SUM(session_starts) AS sessions
           FROM obs_traffic_buckets
           WHERE granularity = 'hour' AND bucket_at >= ?
           GROUP BY substr(bucket_at, 1, 10)
           ORDER BY bucket ASC`
        : `SELECT bucket_at AS bucket, SUM(pv) AS pv, SUM(session_starts) AS sessions
           FROM obs_traffic_buckets
           WHERE granularity = 'hour' AND bucket_at >= ?
           GROUP BY bucket_at
           ORDER BY bucket_at ASC`
    )
    .all(sinceIso) as Array<{ bucket: string; pv: number; sessions: number }>;

  // 热门归一化页面 Top 15
  const topPages = db
    .prepare(
      `SELECT path_template AS path, SUM(pv) AS pv, SUM(session_starts) AS sessions
       FROM obs_traffic_buckets
       WHERE granularity = 'hour' AND bucket_at >= ?
       GROUP BY path_template
       ORDER BY pv DESC
       LIMIT 15`
    )
    .all(sinceIso) as Array<{ path: string; pv: number; sessions: number }>;

  // 国家/地区分布 Top 10
  const regionRows = db
    .prepare(
      `SELECT country_code AS code, SUM(pv) AS pv
       FROM obs_traffic_buckets
       WHERE granularity = 'hour' AND bucket_at >= ?
       GROUP BY country_code
       ORDER BY pv DESC
       LIMIT 10`
    )
    .all(sinceIso) as Array<{ code: string; pv: number }>;

  const totalPv = sumRow.pv;
  const unknownPv = regionRows.find((r) => r.code === "ZZ")?.pv ?? 0;
  const regions = regionRows.map((r) => ({
    code: r.code,
    label: COUNTRY_LABELS[r.code] || r.code,
    pv: r.pv,
    ratio: totalPv > 0 ? Math.round((r.pv / totalPv) * 1000) / 10 : 0,
  }));

  const latestRow = db
    .prepare(`SELECT MAX(last_seen_at) AS latest FROM obs_visitor_seen`)
    .get() as { latest: string | null };

  return opsJson(
    {
      scope: "web",
      range,
      pv: totalPv,
      uv: uvRow.uv,
      sessions: sumRow.sessions,
      activeVisitors5m: active5m,
      activeVisitors30m: active30m,
      newVisitors: newVisitorsRow.c,
      returningVisitors: Math.max(0, uvRow.uv - newVisitorsRow.c),
      loggedInVisitors: loggedInRow.c,
      botExcludedCount: getBotExcludedTotal(),
      geoUnknownRatio: totalPv > 0 ? Math.round((unknownPv / totalPv) * 1000) / 10 : null,
      uvMethod: "first_party_hmac_distinct",
      onlineMethod: "last_activity_window",
      trend: trendRows,
      topPages,
      regions,
    },
    {
      dataAsOf: latestRow.latest,
      source: "first_party_events",
      stale: false,
    }
  );
}
