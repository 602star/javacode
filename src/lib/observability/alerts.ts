import { getDb } from "@/lib/db";
import { getObsDb } from "@/lib/obs-db";
import { getSetting } from "@/lib/settings";
import { OBS_CONFIG } from "./config";
import { sendBarkNotification } from "./bark";
import { renderSystemTemplate } from "@/lib/email-templates";
import { computeQuantile, mergeHistograms } from "./http-metrics";

/**
 * 告警规则评估与生命周期闭环（设计基线 8.1 / 8.2 / 8.3）。
 *
 * 完整支持：
 * - 指标窗口查询 + 最小样本校验（min_samples）
 * - 持续时间（for_seconds）防抖动
 * - 迟滞恢复阈值（recovery_threshold）防频繁抖动
 * - 指纹去重 + 冷却期（cooldown_seconds）+ 静默（silenced_until）
 * - 触发推送（firing）与恢复推送（resolved）
 */

export type AlertRuleRow = {
  id: number;
  rule_key: string;
  name: string;
  enabled: number;
  metric_key: string;
  operator: string;
  threshold: number;
  recovery_threshold: number | null;
  window_seconds: number;
  min_samples: number;
  for_seconds: number;
  severity: string;
  cooldown_seconds: number;
  notify_channels: string;
  description: string | null;
  updated_by: string | null;
  updated_at: string;
};

export type AlertEventRow = {
  id: number;
  rule_id: number;
  rule_key: string;
  fingerprint: string;
  status: "firing" | "acknowledged" | "resolved" | "silenced";
  severity: string;
  started_at: string;
  resolved_at: string | null;
  silenced_until: string | null;
  last_evaluated_at: string;
  last_value: number | null;
  threshold: number | null;
  summary: string;
  dimensions_json: string;
  related_request_id: string | null;
  dedupe_count: number;
  last_notified_at: string | null;
  acked_by: string | null;
  acked_at: string | null;
};

// 记录各规则首次越界时间（用于 for_seconds 持续触发判断）
const g = globalThis as unknown as { __obsAlertPendingSince?: Map<string, number> };
if (!g.__obsAlertPendingSince) {
  g.__obsAlertPendingSince = new Map<string, number>();
}

function compareOp(val: number, op: string, threshold: number): boolean {
  switch (op) {
    case "gt":
      return val > threshold;
    case "gte":
      return val >= threshold;
    case "lt":
      return val < threshold;
    case "lte":
      return val <= threshold;
    default:
      return val > threshold;
  }
}

function isRecovered(val: number, op: string, threshold: number, recoveryThreshold: number | null): boolean {
  const target = recoveryThreshold !== null && recoveryThreshold !== undefined ? recoveryThreshold : threshold;
  switch (op) {
    case "gt":
    case "gte":
      return val <= target;
    case "lt":
    case "lte":
      return val >= target;
    default:
      return val <= target;
  }
}

function queryMetricValue(
  metricKey: string,
  windowSeconds: number
): { value: number | null; samples: number } {
  const obsDb = getObsDb();
  const appDb = getDb();
  const sinceIso = new Date(Date.now() - Math.max(windowSeconds, 60) * 1000).toISOString();

  // HTTP 衍生指标直接从分钟指标桶聚合（精确合并直方图）
  if (metricKey === "http_5xx_rate_percent" || metricKey === "http_latency_p95_ms") {
    const rows = obsDb
      .prepare(
        `SELECT request_count, error_count, histogram_json
         FROM obs_http_metric_buckets
         WHERE bucket_at >= ?`
      )
      .all(sinceIso) as Array<{
      request_count: number;
      error_count: number;
      histogram_json: string;
    }>;

    let totalReq = 0;
    let totalErr = 0;
    const hists: number[][] = [];
    for (const r of rows) {
      totalReq += r.request_count;
      totalErr += r.error_count;
      try {
        hists.push(JSON.parse(r.histogram_json) as number[]);
      } catch {
        // ignore
      }
    }
    if (totalReq === 0) return { value: null, samples: 0 };
    if (metricKey === "http_5xx_rate_percent") {
      return { value: Math.round((totalErr / totalReq) * 10000) / 100, samples: totalReq };
    }
    const merged = mergeHistograms(hists);
    return { value: computeQuantile(merged, 0.95), samples: totalReq };
  }

  // 业务风控指标：窗口内单个交付凭证出现的最大不同 IP 数（检测链接疑似被转发）
  if (metricKey === "grant_max_distinct_ips") {
    const winSec = Math.max(Math.floor(windowSeconds), 60);
    const row = appDb
      .prepare(
        `SELECT grant_id, COUNT(DISTINCT ip) AS ip_cnt, COUNT(*) AS dl_cnt
           FROM download_logs
          WHERE result = 'success'
            AND grant_id IS NOT NULL
            AND ip IS NOT NULL AND ip != ''
            AND created_at >= datetime('now', 'localtime', '-' || ? || ' seconds')
          GROUP BY grant_id
          ORDER BY ip_cnt DESC
          LIMIT 1`
      )
      .get(winSec) as { grant_id: number; ip_cnt: number; dl_cnt: number } | undefined;
    if (!row) return { value: 0, samples: 1 };
    return { value: row.ip_cnt, samples: row.dl_cnt };
  }

  // 业务运营指标：已发布且曾配置过兑换码的项目中，当前未用兑换码 < 5 的项目数
  if (metricKey === "projects_low_code_stock") {
    const row = appDb
      .prepare(
        `SELECT COUNT(*) AS cnt
           FROM projects p
          WHERE p.status = 'published'
            AND EXISTS (SELECT 1 FROM redeem_codes rc0 WHERE rc0.project_id = p.id)
            AND (SELECT COUNT(*) FROM redeem_codes rc WHERE rc.project_id = p.id AND rc.status = 'unused') < 5`
      )
      .get() as { cnt: number } | undefined;
    return { value: row?.cnt ?? 0, samples: 1 };
  }

  // 常规时序指标从 obs_metric_samples 窗口读取
  const rows = obsDb
    .prepare(
      `SELECT value FROM obs_metric_samples
       WHERE metric_key = ? AND recorded_at >= ?
       ORDER BY recorded_at DESC`
    )
    .all(metricKey, sinceIso) as Array<{ value: number }>;

  if (rows.length === 0) return { value: null, samples: 0 };

  // delta 类指标求和，其他取窗口均值（平滑单次 GC 抖动）
  if (metricKey.endsWith("_delta")) {
    const sum = rows.reduce((a, b) => a + b.value, 0);
    return { value: Math.round(sum * 100) / 100, samples: rows.length };
  }
  const avg = rows.reduce((a, b) => a + b.value, 0) / rows.length;
  return { value: Math.round(avg * 100) / 100, samples: rows.length };
}

function buildAlertLink(): string | undefined {
  const siteUrl = getSetting("site_url").trim().replace(/\/+$/, "");
  return siteUrl ? `${siteUrl}/admin/alerts` : undefined;
}

export async function evaluateAllAlertRules(): Promise<string> {
  const db = getObsDb();
  const rules = db
    .prepare(`SELECT * FROM obs_alert_rules WHERE enabled = 1 ORDER BY id ASC`)
    .all() as AlertRuleRow[];

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let fired = 0;
  let resolved = 0;
  const pendingMap = g.__obsAlertPendingSince!;

  for (const rule of rules) {
    const fp = `${rule.rule_key}:${OBS_CONFIG.service}`;
    const { value, samples } = queryMetricValue(rule.metric_key, rule.window_seconds);

    const activeEvent = db
      .prepare(
        `SELECT * FROM obs_alert_events
         WHERE fingerprint = ? AND status IN ('firing', 'acknowledged', 'silenced')
         ORDER BY id DESC LIMIT 1`
      )
      .get(fp) as AlertEventRow | undefined;

    if (value === null || samples < rule.min_samples) {
      pendingMap.delete(fp);
      continue;
    }

    const breached = compareOp(value, rule.operator, rule.threshold);

    if (breached) {
      const since = pendingMap.get(fp) ?? nowMs;
      if (!pendingMap.has(fp)) pendingMap.set(fp, since);

      // 满足持续时间才真正触发
      const elapsedSec = (nowMs - since) / 1000;
      if (elapsedSec < rule.for_seconds && !activeEvent) {
        continue;
      }

      const summary = `${rule.name}：当前值 ${value}（阈值 ${rule.threshold}，样本 ${samples}）`;

      if (activeEvent) {
        // 已有活跃告警：更新计数与最新值，检查是否过冷却且未静默
        const isSilenced =
          activeEvent.status === "silenced" &&
          activeEvent.silenced_until &&
          Date.parse(activeEvent.silenced_until) > nowMs;

        const lastNotifiedMs = activeEvent.last_notified_at
          ? Date.parse(activeEvent.last_notified_at)
          : 0;
        const canReNotify =
          !isSilenced &&
          activeEvent.status === "firing" &&
          nowMs - lastNotifiedMs >= rule.cooldown_seconds * 1000;

        db.prepare(
          `UPDATE obs_alert_events
           SET last_evaluated_at = ?, last_value = ?, summary = ?, dedupe_count = dedupe_count + 1
           WHERE id = ?`
        ).run(nowIso, value, summary, activeEvent.id);

        if (canReNotify && rule.notify_channels.includes("bark")) {
          const tpl = renderSystemTemplate("push_alert_firing", {
            siteName: getSetting("site_name") || "源仓",
            severity: rule.severity.toUpperCase(),
            ruleName: rule.name,
            summary: `${summary}（持续告警提醒）`,
            metricValue: value,
            threshold: rule.threshold,
            time: new Date(nowMs).toLocaleString("zh-CN", { hour12: false }),
          });
          const sent = await sendBarkNotification({
            eventId: activeEvent.id,
            eventKind: "firing",
            title: tpl.subject,
            body: tpl.body,
            url: buildAlertLink(),
          });
          if (sent.ok) {
            db.prepare(`UPDATE obs_alert_events SET last_notified_at = ? WHERE id = ?`).run(
              nowIso,
              activeEvent.id
            );
          }
        }
      } else {
        // 新建告警事件并发送 Bark
        const ins = db
          .prepare(
            `INSERT INTO obs_alert_events (
              rule_id, rule_key, fingerprint, status, severity,
              started_at, last_evaluated_at, last_value, threshold,
              summary, dimensions_json, dedupe_count
            ) VALUES (?, ?, ?, 'firing', ?, ?, ?, ?, ?, ?, ?, 1)`
          )
          .run(
            rule.id,
            rule.rule_key,
            fp,
            rule.severity,
            nowIso,
            nowIso,
            value,
            rule.threshold,
            summary,
            JSON.stringify({ service: OBS_CONFIG.service, instanceId: OBS_CONFIG.instanceId, samples })
          );
        const eventId = Number(ins.lastInsertRowid);
        fired += 1;

        if (rule.notify_channels.includes("bark")) {
          const tpl = renderSystemTemplate("push_alert_firing", {
            siteName: getSetting("site_name") || "源仓",
            severity: rule.severity.toUpperCase(),
            ruleName: rule.name,
            summary,
            metricValue: value,
            threshold: rule.threshold,
            time: new Date(nowMs).toLocaleString("zh-CN", { hour12: false }),
          });
          const sent = await sendBarkNotification({
            eventId,
            eventKind: "firing",
            title: tpl.subject,
            body: tpl.body,
            url: buildAlertLink(),
          });
          if (sent.ok) {
            db.prepare(`UPDATE obs_alert_events SET last_notified_at = ? WHERE id = ?`).run(
              nowIso,
              eventId
            );
          }
        }
      }
    } else {
      pendingMap.delete(fp);
      // 检查迟滞恢复
      if (
        activeEvent &&
        isRecovered(value, rule.operator, rule.threshold, rule.recovery_threshold)
      ) {
        db.prepare(
          `UPDATE obs_alert_events
           SET status = 'resolved', resolved_at = ?, last_evaluated_at = ?, last_value = ?
           WHERE id = ?`
        ).run(nowIso, nowIso, value, activeEvent.id);
        resolved += 1;

        if (rule.notify_channels.includes("bark")) {
          const tpl = renderSystemTemplate("push_alert_resolved", {
            siteName: getSetting("site_name") || "源仓",
            ruleName: rule.name,
            metricValue: value,
            time: new Date(nowMs).toLocaleString("zh-CN", { hour12: false }),
          });
          await sendBarkNotification({
            eventId: activeEvent.id,
            eventKind: "resolved",
            title: tpl.subject,
            body: tpl.body,
            url: buildAlertLink(),
          });
        }
      }
    }
  }

  return `评估 ${rules.length} 条规则（新触发 ${fired}，恢复 ${resolved}）`;
}
