import { getDb } from "@/lib/db";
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
};

function recordRuntimeSamples(): string {
  const db = getDb();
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
  await runJob(
    {
      jobKey: "metrics_collector",
      expectedIntervalSec: OBS_CONFIG.samplingIntervalSec,
      maxRuntimeSec: 15,
      recordRunLog: false, // 每分钟跑，只写心跳避免 task_runs 膨胀
    },
    () => recordRuntimeSamples()
  );

  await runJob(
    {
      jobKey: "alert_evaluator",
      expectedIntervalSec: OBS_CONFIG.samplingIntervalSec,
      maxRuntimeSec: 25,
      recordRunLog: false,
    },
    () => evaluateAllAlertRules()
  );

  await runJob(
    {
      jobKey: "email_outbox_retry",
      expectedIntervalSec: OBS_CONFIG.samplingIntervalSec,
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

  g.__obsMainTimer = setInterval(() => {
    void runOneCollectionCycle();
  }, OBS_CONFIG.samplingIntervalSec * 1000);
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
      samplingIntervalSec: OBS_CONFIG.samplingIntervalSec,
    },
  });
}
