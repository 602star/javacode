import { NextRequest, NextResponse } from "next/server";
import { getObsDb } from "@/lib/obs-db";
import { requireSuper } from "@/lib/auth";
import { OBS_CONFIG } from "@/lib/observability/config";
import { sampleNodeRuntime } from "@/lib/observability/node-runtime";
import { sampleCgroupMemory } from "@/lib/observability/cgroup";
import { sampleSqliteHealth } from "@/lib/observability/sqlite-metrics";
import { logSink } from "@/lib/observability/log-sink";
import { listHeartbeats } from "@/lib/observability/heartbeat";
import {
  getHighFreqUntilIso,
  getMetricsRetentionDays,
  getSamplingIntervalSec,
  reloadObservabilityCollectorSchedule,
  runOneCollectionCycle,
  syncHighFreqGuard,
} from "@/lib/observability/collector";
import { opsJson, parseTimeWindow } from "@/lib/observability/api-envelope";
import { updateSettings } from "@/lib/settings";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const SERIES_KEYS = [
  "process_rss_mb",
  "event_loop_delay_p95_ms",
  "process_cpu_percent_one_core",
  "sqlite_wal_mb",
] as const;

/** 按查询跨度决定降采样桶宽（秒），0 表示返回原始采样点，防止长跨度截断或前端过载 */
function chooseBucketSec(spanMs: number): number {
  const hours = spanMs / (3600 * 1000);
  if (hours <= 6) return 0;
  if (hours <= 24) return 300; // 5 分钟
  if (hours <= 24 * 7) return 1800; // 30 分钟
  if (hours <= 24 * 30) return 7200; // 2 小时
  if (hours <= 24 * 90) return 21600; // 6 小时
  return 43200; // 12 小时
}

function csvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const params = req.nextUrl.searchParams;
  const { range, ms, sinceIso, untilIso } = parseTimeWindow(params, "1h");
  const exportFmt = params.get("export"); // "csv" | "json" | null

  const samplingIntervalSec = getSamplingIntervalSec();
  const metricsRetentionDays = getMetricsRetentionDays();

  const db = getObsDb();
  const bucketSec = exportFmt ? 0 : chooseBucketSec(ms);

  type SeriesPoint = { t: string; v: number; max?: number; min?: number; samples?: number };
  const series: Record<string, SeriesPoint[]> = {};
  for (const k of SERIES_KEYS) series[k] = [];
  let latestSampleAt: string | null = null;
  let totalRawPoints = 0;

  const placeholders = SERIES_KEYS.map(() => "?").join(",");

  if (bucketSec > 0) {
    const rows = db
      .prepare(
        `SELECT
           metric_key,
           MIN(recorded_at) AS bucket_at,
           ROUND(AVG(value), 2) AS avg_val,
           ROUND(MAX(value), 2) AS max_val,
           ROUND(MIN(value), 2) AS min_val,
           COUNT(*) AS cnt
         FROM obs_metric_samples
         WHERE metric_key IN (${placeholders})
           AND recorded_at >= ?
           AND recorded_at <= ?
         GROUP BY metric_key, CAST(strftime('%s', recorded_at) / ? AS INTEGER)
         ORDER BY bucket_at ASC`
      )
      .all(...SERIES_KEYS, sinceIso, untilIso, bucketSec) as Array<{
      metric_key: string;
      bucket_at: string;
      avg_val: number;
      max_val: number;
      min_val: number;
      cnt: number;
    }>;

    for (const r of rows) {
      series[r.metric_key]?.push({
        t: r.bucket_at,
        v: r.avg_val,
        max: r.max_val,
        min: r.min_val,
        samples: r.cnt,
      });
      totalRawPoints += r.cnt;
      if (!latestSampleAt || r.bucket_at > latestSampleAt) {
        latestSampleAt = r.bucket_at;
      }
    }
  } else {
    // 原始点查询（短窗口或导出；导出限制最高 200,000 行防止内存峰值）
    const limit = exportFmt ? 200000 : 10000;
    const rows = db
      .prepare(
        `SELECT metric_key, recorded_at, value
         FROM obs_metric_samples
         WHERE metric_key IN (${placeholders})
           AND recorded_at >= ?
           AND recorded_at <= ?
         ORDER BY recorded_at ASC
         LIMIT ?`
      )
      .all(...SERIES_KEYS, sinceIso, untilIso, limit) as Array<{
      metric_key: string;
      recorded_at: string;
      value: number;
    }>;

    for (const r of rows) {
      series[r.metric_key]?.push({ t: r.recorded_at, v: r.value });
      totalRawPoints += 1;
      if (!latestSampleAt || r.recorded_at > latestSampleAt) {
        latestSampleAt = r.recorded_at;
      }
    }
  }

  // —— 导出 CSV / JSON ——
  if (exportFmt === "csv" || exportFmt === "json") {
    const tag = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    logAdmin(
      guard.session,
      "ops.runtime.export",
      null,
      `导出运行监控指标 ${exportFmt.toUpperCase()}（区间 ${range}，${totalRawPoints} 条样本）`,
      getClientIp(req)
    );

    if (exportFmt === "json") {
      const payload = {
        exportedAt: new Date().toISOString(),
        service: OBS_CONFIG.service,
        instanceId: OBS_CONFIG.instanceId,
        range,
        windowStart: sinceIso,
        windowEnd: untilIso,
        samplingIntervalSec,
        metricsRetentionDays,
        series,
      };
      return new NextResponse(JSON.stringify(payload, null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="ops-metrics-${range}-${tag}.json"`,
          "Cache-Control": "no-store",
        },
      });
    }

    // CSV：按时间戳对齐各指标为宽表，便于 Excel 直接画图
    const byTime = new Map<string, Record<string, number>>();
    for (const k of SERIES_KEYS) {
      for (const p of series[k]) {
        let rec = byTime.get(p.t);
        if (!rec) {
          rec = {};
          byTime.set(p.t, rec);
        }
        rec[k] = p.v;
      }
    }
    const times = Array.from(byTime.keys()).sort();
    const lines = [
      [
        "采集时间 (UTC ISO)",
        "Node RSS (MiB)",
        "Event Loop P95 (ms)",
        "进程 CPU (单核%)",
        "SQLite WAL (MiB)",
      ]
        .map(csvCell)
        .join(","),
    ];
    for (const t of times) {
      const rec = byTime.get(t)!;
      lines.push(
        [
          t,
          rec.process_rss_mb ?? "",
          rec.event_loop_delay_p95_ms ?? "",
          rec.process_cpu_percent_one_core ?? "",
          rec.sqlite_wal_mb ?? "",
        ]
          .map(csvCell)
          .join(",")
      );
    }
    return new NextResponse("\uFEFF" + lines.join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="ops-metrics-${range}-${tag}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const node = sampleNodeRuntime();
  const container = sampleCgroupMemory();
  const sqlite = sampleSqliteHealth();
  const sink = logSink.getStats();
  const heartbeats = listHeartbeats();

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
      windowStart: sinceIso,
      windowEnd: untilIso,
      bucketSeconds: bucketSec,
      config: {
        samplingIntervalSec,
        metricsRetentionDays,
        highFreqUntil: getHighFreqUntilIso(),
      },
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
      samplingIntervalSeconds: samplingIntervalSec,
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
    {
      dataAsOf: new Date().toISOString(),
      source: "collector",
      stale: false,
      samplingIntervalSeconds: getSamplingIntervalSec(),
    }
  );
}

/** 在线修改采集间隔与指标保留天数（无需重启，立即热生效） */
export async function PATCH(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  let body: { samplingIntervalSec?: unknown; metricsRetentionDays?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const patch: Record<string, string> = {};
  if (body.samplingIntervalSec !== undefined) {
    const sec = Math.round(Number(body.samplingIntervalSec));
    if (!Number.isFinite(sec) || sec < 15 || sec > 3600) {
      return NextResponse.json(
        { error: "采集间隔需在 15 秒至 3600 秒之间" },
        { status: 400 }
      );
    }
    patch.obs_sampling_interval_sec = String(sec);
  }
  if (body.metricsRetentionDays !== undefined) {
    const days = Math.round(Number(body.metricsRetentionDays));
    if (!Number.isFinite(days) || days < 3 || days > 365) {
      return NextResponse.json(
        { error: "指标保留天数需在 3 天至 365 天之间" },
        { status: 400 }
      );
    }
    patch.obs_metrics_days = String(days);
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "未提供需要更新的配置项" }, { status: 400 });
  }

  updateSettings(patch);
  if ("obs_sampling_interval_sec" in patch) {
    syncHighFreqGuard(Number(patch.obs_sampling_interval_sec));
    reloadObservabilityCollectorSchedule();
  }

  const samplingIntervalSec = getSamplingIntervalSec();
  const metricsRetentionDays = getMetricsRetentionDays();
  const highFreqUntil = getHighFreqUntilIso();

  logAdmin(
    guard.session,
    "ops.config.update",
    null,
    `更新监控策略：采集间隔 ${samplingIntervalSec}s${highFreqUntil ? "（高频排障，24h后自动恢复60s）" : ""}，保留 ${metricsRetentionDays} 天`,
    getClientIp(req)
  );

  return opsJson(
    {
      ok: true,
      config: { samplingIntervalSec, metricsRetentionDays, highFreqUntil },
    },
    {
      dataAsOf: new Date().toISOString(),
      source: "collector",
      stale: false,
      samplingIntervalSeconds: samplingIntervalSec,
    }
  );
}
