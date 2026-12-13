import { getDb } from "./db";
import type { SessionPayload } from "./crypto";
import { logger } from "./observability/logger";
import { redactString } from "./observability/redact";

/** 审计级别：info 常规 / warn 需留意 / danger 高风险（删除、批量、设置变更、登录失败） */
export type LogLevel = "info" | "warn" | "danger";

/** action 前缀 → 默认级别。调用方可显式覆盖。 */
const ACTION_LEVEL: Array<[string, LogLevel]> = [
  ["admin.login_failed", "danger"],
  ["admin.delete", "danger"],
  ["admin.role_change", "danger"],
  ["admin.disable", "danger"],
  ["admin.reset_password", "danger"],
  ["user.delete", "danger"],
  ["grant.revoke", "danger"],
  ["code.delete", "danger"],
  ["project.delete", "danger"],
  ["category.delete", "danger"],
  ["tag.delete", "warn"],
  ["settings.update", "warn"],
  ["code.import", "warn"],
  ["admin.create", "warn"],
  ["admin.enable", "warn"],
  ["admin.password_change", "warn"],
  ["alerts.rule_update", "warn"],
  ["alerts.bark_test", "info"],
  ["logs.export", "warn"],
  ["system.wal_checkpoint", "warn"],
];

function inferLevel(action: string): LogLevel {
  for (const [prefix, level] of ACTION_LEVEL) {
    if (action === prefix) return level;
  }
  return "info";
}

/**
 * 后台操作审计。
 * 写入失败时记录到结构化错误日志，避免静默丢失。
 */
export function logAdmin(
  session: SessionPayload | null,
  action: string,
  target?: string | null,
  detail?: string | null,
  ip?: string | null,
  level?: LogLevel,
  opts?: { requestId?: string | null; result?: "success" | "failure" }
): void {
  const finalLevel = level ?? inferLevel(action);
  const safeDetail = detail ? redactString(String(detail), 500) : null;
  const result = opts?.result ?? "success";
  try {
    getDb()
      .prepare(
        `INSERT INTO admin_logs (admin_id, username, action, target, detail, ip, level, result, request_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        session?.id ?? null,
        session?.username ?? null,
        action,
        target ?? null,
        safeDetail,
        ip ?? null,
        finalLevel,
        result,
        opts?.requestId ?? null
      );
    if (finalLevel === "danger") {
      logger.warn(`高危管理操作: ${action}`, {
        component: "admin-audit",
        eventType: action,
        requestId: opts?.requestId,
        extra: { actor: session?.username ?? null, target: target ?? null, result },
      });
    }
  } catch (err) {
    logger.error("操作审计写入失败", {
      component: "admin-audit",
      eventType: "audit.write_failed",
      requestId: opts?.requestId,
      error: err,
      extra: { action, target },
    });
  }
}

/**
 * 记录未登录场景的事件（如登录失败）。
 * 与 logAdmin 分开，避免把“声称的用户名”误当成已认证身份。
 */
export function logAnonymous(
  username: string | null,
  action: string,
  target?: string | null,
  detail?: string | null,
  ip?: string | null,
  level?: LogLevel,
  opts?: { requestId?: string | null; result?: "success" | "failure" }
): void {
  const finalLevel = level ?? inferLevel(action);
  const safeDetail = detail ? redactString(String(detail), 500) : null;
  try {
    getDb()
      .prepare(
        `INSERT INTO admin_logs (admin_id, username, action, target, detail, ip, level, result, request_id)
         VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        username ?? null,
        action,
        target ?? null,
        safeDetail,
        ip ?? null,
        finalLevel,
        opts?.result ?? "failure",
        opts?.requestId ?? null
      );
  } catch (err) {
    logger.error("匿名审计写入失败", {
      component: "admin-audit",
      eventType: "audit.write_failed",
      requestId: opts?.requestId,
      error: err,
      extra: { action },
    });
  }
}