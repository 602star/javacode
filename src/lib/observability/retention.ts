import { getDb } from "@/lib/db";
import { getNumberSetting } from "@/lib/settings";

/**
 * 定时分批清理保留策略（设计基线 9.4）。
 *
 * - 严格分批删除（每批上限 2000 行），避免大表 DELETE 长时间锁库；
 * - 分别按配置保留期清理系统日志、HTTP 指标桶、错误请求、时序指标、任务日志、告警历史与访问去重键。
 */

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - Math.max(days, 1) * 86400 * 1000).toISOString();
}

function batchDeleteByRowId(
  table: string,
  timeCol: string,
  cutoffIso: string,
  maxBatches = 5
): number {
  const db = getDb();
  let deleted = 0;
  const stmt = db.prepare(
    `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${timeCol} < ? LIMIT 2000)`
  );
  for (let i = 0; i < maxBatches; i++) {
    const r = stmt.run(cutoffIso);
    deleted += r.changes;
    if (r.changes < 2000) break;
  }
  return deleted;
}

export function runRetentionCleanup(): string {
  const sysDays = Math.max(getNumberSetting("obs_system_logs_days", 14), 3);
  const loginDays = Math.max(getNumberSetting("obs_login_audit_days", 180), 30);
  const metricDays = Math.max(getNumberSetting("obs_metrics_days", 14), 3);
  const alertDays = Math.max(getNumberSetting("obs_alerts_days", 90), 14);

  const stats: Record<string, number> = {
    system_logs: batchDeleteByRowId("obs_system_logs", "created_at", isoDaysAgo(sysDays)),
    http_errors: batchDeleteByRowId("obs_http_error_events", "occurred_at", isoDaysAgo(sysDays)),
    http_buckets: batchDeleteByRowId("obs_http_metric_buckets", "bucket_at", isoDaysAgo(metricDays)),
    metric_samples: batchDeleteByRowId("obs_metric_samples", "recorded_at", isoDaysAgo(metricDays)),
    task_runs: batchDeleteByRowId("obs_task_runs", "started_at", isoDaysAgo(30)),
    login_events: batchDeleteByRowId("obs_login_events", "occurred_at", isoDaysAgo(loginDays)),
    alert_events: batchDeleteByRowId("obs_alert_events", "started_at", isoDaysAgo(alertDays)),
    deliveries: batchDeleteByRowId("obs_notification_deliveries", "created_at", isoDaysAgo(alertDays)),
    visitors: batchDeleteByRowId("obs_visitor_seen", "last_seen_at", isoDaysAgo(90)),
    traffic_buckets: batchDeleteByRowId("obs_traffic_buckets", "bucket_at", isoDaysAgo(365)),
    page_views: batchDeleteByRowId("page_views", "created_at", isoDaysAgo(90).replace("T", " ").slice(0, 19)),
    expired_reset_tokens: batchDeleteByRowId("password_reset_tokens", "expires_at", isoDaysAgo(7).replace("T", " ").slice(0, 19)),
  };

  const total = Object.values(stats).reduce((a, b) => a + b, 0);
  return `清理完成，共删除 ${total} 条过期记录 (${Object.entries(stats)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}:${v}`)
    .join(", ") || "无过期数据"})`;
}
