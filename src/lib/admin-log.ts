import { getDb } from "./db";
import type { SessionPayload } from "./crypto";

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
];

function inferLevel(action: string): LogLevel {
  for (const [prefix, level] of ACTION_LEVEL) {
    if (action === prefix) return level;
  }
  return "info";
}

/**
 * 后台操作审计。
 * 只做“记录”用途，任何失败都不应阻断主流程。
 */
export function logAdmin(
  session: SessionPayload | null,
  action: string,
  target?: string | null,
  detail?: string | null,
  ip?: string | null,
  level?: LogLevel
): void {
  try {
    getDb()
      .prepare(
        `INSERT INTO admin_logs (admin_id, username, action, target, detail, ip, level)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        session?.id ?? null,
        session?.username ?? null,
        action,
        target ?? null,
        detail ? String(detail).slice(0, 500) : null,
        ip ?? null,
        level ?? inferLevel(action)
      );
  } catch {
    // 审计写入失败不影响业务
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
  level?: LogLevel
): void {
  try {
    getDb()
      .prepare(
        `INSERT INTO admin_logs (admin_id, username, action, target, detail, ip, level)
         VALUES (NULL, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        username ?? null,
        action,
        target ?? null,
        detail ? String(detail).slice(0, 500) : null,
        ip ?? null,
        level ?? inferLevel(action)
      );
  } catch {
    // 审计写入失败不影响业务
  }
}