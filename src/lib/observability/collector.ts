import { getDb } from "@/lib/db";
import { getObsDb } from "@/lib/obs-db";
import { OBS_CONFIG } from "./config";
import { sampleNodeRuntime, shutdownNodeRuntimeMonitor } from "./node-runtime";
import { sampleCgroupMemory } from "./cgroup";
import { consumeSqliteBusyDelta, sampleSqliteHealth } from "./sqlite-metrics";
import { httpMetrics } from "./http-metrics";
import { logSink } from "./log-sink";
import { runJob } from "./heartbeat";
import { evaluateAllAlertRules } from "./alerts";
import { runRetentionCleanup } from "./retention";
import { runDailyAutoBackupIfDue } from "@/lib/backup";
import { runDailyAutoLinkCheckIfDue } from "@/lib/link-checker";
import { retryDueOutboxEmails } from "@/lib/mailer";
import { logger } from "./logger";

/**
 * 统一后台指标采集与调度器（设计基线 6.1 / 6.3 / 11.1）。
 *
 * - 每 60s 执行一次：采集 Node/cgroup/SQLite/LogSink 指标并落库、刷新 HTTP 桶、评估告警规则；
 * - 每 6 小时执行一次：分批清理过期日志与指标；
 * - 全部通过 runJob 包装，严格防重叠、超时中断、记录心跳与任务日志；
 * - 支持优雅停机（flush 日志与指标、释放定时器与 histogram）。
 */

const g = globalThis as unknown as {
  __obsCollectorStarted?: boolean;
  __obsMainTimer?: ReturnType<typeof setInterval>;
  __obsCleanupTimer?: ReturnType<typeof setInterval>;
  __obsLastDroppedTotal?: number;
  __obsCurrentIntervalSec?: number;
};

/** 从数据库直接读取当前配置的采集间隔（秒，允许 15~3600s，绕过 React cache 以便后台热读取） */
export function getSamplingIntervalSec(): number {
  try {
    const row = getDb()
      .prepare("SELECT value FROM site_settings WHERE key = 'obs_sampling_interval_sec'")
      .get() as { value: string | null } | undefined;
    const n = Number(row?.value);
    if (Number.isFinite(n) && n >= 15 && n <= 3600) {
      return Math.round(n);
    }
  } catch {
    // 数据库尚未初始化时回退默认值
  }
  return OBS_CONFIG.samplingIntervalSec;
}

/** 从数据库直接读取指标保留天数（天，允许 3~365 天） */
export function getMetricsRetentionDays(): number {
  try {
    const row = getDb()
      .prepare("SELECT value FROM site_settings WHERE key = 'obs_metrics_days'")
      .get() as { value: string | null } | undefined;
    const n = Number(row?.value);
    if (Number.isFinite(n) && n >= 3 && n <= 365) {
      return Math.round(n);
    }
  } catch {
    // ignore
  }
  return 30;
}

/** 高频采集（<60s）最长持续时长，到期自动回退为 60s 防止长期压迫磁盘 */
export const HIGH_FREQ_MAX_HOURS = 24;

/** 读取高频排障模式到期时间（仅当当前频率 <60s 且未过期时返回 ISO 字符串） */
export function getHighFreqUntilIso(): string | null {
  try {
    const sec = getSamplingIntervalSec();
    if (sec >= 60) return null;
    const row = getDb()
      .prepare("SELECT value FROM site_settings WHERE key = 'obs_high_freq_until'")
      .get() as { value: string | null } | undefined;
    const raw = (row?.value ?? "").trim();
    if (!raw) return null;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  } catch {
    return null;
  }
}

/** 调整采集频率时同步高频 24 小时自动回退保护时间 */
export function syncHighFreqGuard(intervalSec: number): string | null {
  const db = getDb();
  const stmt = db.prepare(
    `INSERT INTO site_settings (key, value) VALUES ('obs_high_freq_until', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  if (intervalSec < 60) {
    const untilIso = new Date(Date.now() + HIGH_FREQ_MAX_HOURS * 3600 * 1000).toISOString();
    stmt.run(untilIso);
    return untilIso;
  }
  stmt.run("");
  return null;
}

/** 检查高频采样是否已满 24 小时，到期则自动回退至 60s 并热重置定时器 */
function checkAndRevertHighFreqIfExpired(): void {
  try {
    const sec = getSamplingIntervalSec();
    if (sec >= 60) return;
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM site_settings WHERE key = 'obs_high_freq_until'")
      .get() as { value: string | null } | undefined;
    const raw = (row?.value ?? "").trim();
    if (!raw) {
      // 若通过其他途径设置了 <60s 但未写到期时间，补写 24h 保护窗
      syncHighFreqGuard(sec);
      return;
    }
    const untilMs = Date.parse(raw);
    if (!Number.isFinite(untilMs) || Date.now() >= untilMs) {
      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO site_settings (key, value) VALUES ('obs_sampling_interval_sec', '60')
           ON CONFLICT(key) DO UPDATE SET value = '60'`
        ).run();
        db.prepare(
          `INSERT INTO site_settings (key, value) VALUES ('obs_high_freq_until', '')
           ON CONFLICT(key) DO UPDATE SET value = ''`
        ).run();
      });
      tx();
      reloadObservabilityCollectorSchedule();
      logger.info("高频排障采集已满 24 小时，已自动回退为 60 秒默认频率", {
        component: "collector",
        eventType: "collector.high_freq_reverted",
        extra: { previousIntervalSec: sec, newIntervalSec: 60 },
      });
    }
  } catch {
    // 忽略异常，避免影响主采集
  }
}

/** 修改采集频率设置后调用，无需重启即可热切换后台采样定时器 */
export function reloadObservabilityCollectorSchedule(): number {
  const sec = getSamplingIntervalSec();
  if (!g.__obsCollectorStarted) return sec;
  if (g.__obsCurrentIntervalSec === sec && g.__obsMainTimer) return sec;

  if (g.__obsMainTimer) {
    clearInterval(g.__obsMainTimer);
  }
  g.__obsCurrentIntervalSec = sec;
  g.__obsMainTimer = setInterval(() => {
    void runOneCollectionCycle();
  }, sec * 1000);
  if (typeof g.__obsMainTimer.unref === "function") g.__obsMainTimer.unref();

  logger.info("可观测性采集频率已热更新", {
    component: "collector",
    eventType: "collector.rescheduled",
    extra: {
      instanceId: OBS_CONFIG.instanceId,
      samplingIntervalSec: sec,
    },
  });
  return sec;
}

function recordRuntimeSamples(): string {
  const db = getObsDb();
  const recordedAt = new Date().toISOString();
  const node = sampleNodeRuntime();
  const cg = sampleCgroupMemory();
  const sqlite = sampleSqliteHealth();
  const sink = logSink.getStats();

  const busyDelta = consumeSqliteBusyDelta();
  const prevDropped = g.__obsLastDroppedTotal ?? 0;
  const droppedDelta = Math.max(0, sink.droppedTotal - prevDropped);
  g.__obsLastDroppedTotal = sink.droppedTotal;

  const samples: Array<{
    source: string;
    metric_key: string;
    value: number;
    unit: string;
  }> = [
    { source: "process", metric_key: "process_rss_bytes", value: node.rssBytes, unit: "bytes" },
    { source: "process", metric_key: "process_rss_mb", value: Math.round((node.rssBytes / 1048576) * 100) / 100, unit: "MiB" },
    { source: "process", metric_key: "process_heap_used_bytes", value: node.heapUsedBytes, unit: "bytes" },
    { source: "process", metric_key: "process_heap_total_bytes", value: node.heapTotalBytes, unit: "bytes" },
    { source: "process", metric_key: "process_cpu_percent_one_core", value: node.cpuPercentOneCore, unit: "percent" },
    { source: "process", metric_key: "event_loop_delay_p95_ms", value: node.eventLoopDelayP95Ms, unit: "ms" },
    { source: "process", metric_key: "event_loop_delay_p99_ms", value: node.eventLoopDelayP99Ms, unit: "ms" },
    { source: "process", metric_key: "event_loop_utilization", value: node.eventLoopUtilization, unit: "ratio" },
    { source: "sqlite", metric_key: "sqlite_ping_ms", value: sqlite.pingMs, unit: "ms" },
    { source: "sqlite", metric_key: "sqlite_db_bytes", value: sqlite.sizeBytes, unit: "bytes" },
    { source: "sqlite", metric_key: "sqlite_wal_bytes", value: sqlite.walBytes, unit: "bytes" },
    { source: "sqlite", metric_key: "sqlite_wal_mb", value: Math.round((sqlite.walBytes / 1048576) * 100) / 100, unit: "MiB" },
    { source: "sqlite", metric_key: "sqlite_busy_delta", value: busyDelta, unit: "count" },
    { source: "log_sink", metric_key: "log_sink_queue_depth", value: sink.queueDepth, unit: "count" },
    { source: "log_sink", metric_key: "log_sink_dropped_delta", value: droppedDelta, unit: "count" },
  ];

  if (cg.usedBytes !== null) {
    samples.push({
      source: cg.source,
      metric_key: "container_memory_used_bytes",
      value: cg.usedBytes,
      unit: "bytes",
    });
  }
  if (cg.usagePercent !== null) {
    samples.push({
      source: cg.source,
      metric_key: "container_memory_usage_percent",
      value: cg.usagePercent,
      unit: "percent",
    });
  }

  const stmt = db.prepare(`
    INSERT INTO obs_metric_samples (
      recorded_at, service, instance_id, source, metric_key, value, unit, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ok')
  `);
  const tx = db.transaction(() => {
    for (const s of samples) {
      stmt.run(
        recordedAt,
        OBS_CONFIG.service,
        OBS_CONFIG.instanceId,
        s.source,
        s.metric_key,
        s.value,
        s.unit
      );
    }
  });
  tx();

  const flushedBuckets = httpMetrics.flush();
  return `写入 ${samples.length} 项运行指标，刷新 ${flushedBuckets} 个 HTTP 桶`;
}

export async function runOneCollectionCycle(): Promise<void> {
  checkAndRevertHighFreqIfExpired();
  const intervalSec = getSamplingIntervalSec();
  await runJob(
    {
      jobKey: "metrics_collector",
      expectedIntervalSec: intervalSec,
      maxRuntimeSec: 15,
      recordRunLog: false, // 周期执行，只写心跳避免 task_runs 膨胀
    },
    () => recordRuntimeSamples()
  );

  await runJob(
    {
      jobKey: "alert_evaluator",
      expectedIntervalSec: intervalSec,
      maxRuntimeSec: 25,
      recordRunLog: false,
    },
    () => evaluateAllAlertRules()
  );

  await runJob(
    {
      jobKey: "email_outbox_retry",
      expectedIntervalSec: intervalSec,
      maxRuntimeSec: 25,
      recordRunLog: false,
    },
    () => retryDueOutboxEmails(10)
  );
}

export function startObservabilityCollector(): void {
  if (g.__obsCollectorStarted) return;
  // 构建阶段不启动后台定时器
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  g.__obsCollectorStarted = true;

  // 启动后延迟 5 秒做首次采样，避免阻塞冷启动
  const bootTimer = setTimeout(() => {
    void runOneCollectionCycle();
  }, 5000);
  if (typeof bootTimer.unref === "function") bootTimer.unref();

  const intervalSec = getSamplingIntervalSec();
  g.__obsCurrentIntervalSec = intervalSec;
  g.__obsMainTimer = setInterval(() => {
    void runOneCollectionCycle();
  }, intervalSec * 1000);
  if (typeof g.__obsMainTimer.unref === "function") g.__obsMainTimer.unref();

  const runDailyMaintenanceCycle = () => {
    void runJob(
      {
        jobKey: "retention_cleanup",
        expectedIntervalSec: 6 * 3600,
        maxRuntimeSec: 60,
        recordRunLog: true,
      },
      () => runRetentionCleanup()
    );
    void runJob(
      {
        jobKey: "daily_db_backup",
        expectedIntervalSec: 24 * 3600,
        maxRuntimeSec: 120,
        recordRunLog: true,
      },
      () => runDailyAutoBackupIfDue()
    );
    void runJob(
      {
        jobKey: "daily_link_check",
        expectedIntervalSec: 24 * 3600,
        maxRuntimeSec: 180,
        recordRunLog: true,
      },
      () => runDailyAutoLinkCheckIfDue()
    );
  };

  // 启动后延迟 2 分钟做一次幂等检查（防止频繁重启间隔 <6 小时导致每日任务永不触发）
  const bootMaintenanceTimer = setTimeout(runDailyMaintenanceCycle, 2 * 60 * 1000);
  if (typeof bootMaintenanceTimer.unref === "function") bootMaintenanceTimer.unref();

  // 每 6 小时执行一次分批保留清理、每日自动在线备份与外链巡检（记入 task_runs）
  g.__obsCleanupTimer = setInterval(runDailyMaintenanceCycle, 6 * 3600 * 1000);
  if (typeof g.__obsCleanupTimer.unref === "function") g.__obsCleanupTimer.unref();

  const handleExit = () => {
    if (g.__obsMainTimer) clearInterval(g.__obsMainTimer);
    if (g.__obsCleanupTimer) clearInterval(g.__obsCleanupTimer);
    httpMetrics.flush();
    logSink.shutdown();
    shutdownNodeRuntimeMonitor();
  };
  process.once("SIGTERM", handleExit);
  process.once("SIGINT", handleExit);

  logger.info("可观测性后台采集器已启动", {
    component: "collector",
    eventType: "collector.started",
    extra: {
      instanceId: OBS_CONFIG.instanceId,
      samplingIntervalSec: intervalSec,
    },
  });
}
