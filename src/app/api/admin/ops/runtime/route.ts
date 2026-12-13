import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { requireSuper } from "@/lib/auth";
import { OBS_CONFIG } from "@/lib/observability/config";
import { sampleNodeRuntime } from "@/lib/observability/node-runtime";
import { sampleCgroupMemory } from "@/lib/observability/cgroup";
import { sampleSqliteHealth } from "@/lib/observability/sqlite-metrics";
import { logSink } from "@/lib/observability/log-sink";
import { listHeartbeats } from "@/lib/observability/heartbeat";
import { runOneCollectionCycle } from "@/lib/observability/collector";
import { opsJson, parseRangeMs } from "@/lib/observability/api-envelope";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const { range, sinceIso } = parseRangeMs(req.nextUrl.searchParams.get("range"), "1h");

  const node = sampleNodeRuntime();
  const container = sampleCgroupMemory();
  const sqlite = sampleSqliteHealth();
  const sink = logSink.getStats();
  const heartbeats = listHeartbeats();

  const db = getDb();
  const seriesKeys = [
    "process_rss_mb",
    "event_loop_delay_p95_ms",
    "process_cpu_percent_one_core",
    "sqlite_wal_mb",
  ];
  const rows = db
    .prepare(
      `SELECT metric_key, recorded_at, value
       FROM obs_metric_samples
       WHERE metric_key IN (${seriesKeys.map(() => "?").join(",")})
         AND recorded_at >= ?
       ORDER BY recorded_at ASC
       LIMIT 2000`
    )
    .all(...seriesKeys, sinceIso) as Array<{
    metric_key: string;
    recorded_at: string;
    value: number;
  }>;

  const series: Record<string, Array<{ t: string; v: number }>> = {};
  for (const k of seriesKeys) series[k] = [];
  let latestSampleAt: string | null = null;
  for (const r of rows) {
    series[r.metric_key]?.push({ t: r.recorded_at, v: r.value });
    if (!latestSampleAt || r.recorded_at > latestSampleAt) {
      latestSampleAt = r.recorded_at;
    }
  }

  // 检查采集器心跳是否过期
  const collectorHb = heartbeats.find((h) => h.job_key === "metrics_collector");
  const isStale = collectorHb ? collectorHb.isStale : latestSampleAt === null;

  return opsJson(
    {
      service: OBS_CONFIG.service,
      instanceId: OBS_CONFIG.instanceId,
      environment: OBS_CONFIG.environment,
      startedAt: OBS_CONFIG.startedAt,
      range,
      process: node,
      container,
      database: sqlite,
      logSink: sink,
      heartbeats,
      series,
    },
    {
      dataAsOf: latestSampleAt ?? new Date().toISOString(),
      source: "process+cgroup+sqlite",
      stale: isStale,
    }
  );
}

/** 手动触发一次立即采样与告警评估 */
export async function POST() {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  await runOneCollectionCycle();
  return opsJson(
    { ok: true },
    { dataAsOf: new Date().toISOString(), source: "collector", stale: false }
  );
}
