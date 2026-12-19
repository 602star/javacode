import { createHmac } from "node:crypto";
import { getObsDb } from "@/lib/obs-db";
import { getSessionSecret } from "@/lib/secret";
import { logger } from "./logger";

/**
 * 独立登录安全审计模块（设计基线 4.3）。
 *
 * - 与普通系统日志队列解耦，直接可靠写入 obs_login_events；
 * - 统一覆盖管理员与前台用户的登录成功/失败/限流拦截/登出事件；
 * - 对失败账号做 HMAC-SHA256 安全摘要（identifierHash），既可关联暴力破解又不存明文敏感账号。
 */

export type LoginEventType =
  | "login.success"
  | "login.failure"
  | "login.blocked"
  | "logout"
  | "register.success"
  | "session.revoked";

export type LoginResult = "success" | "failure" | "blocked";

export type LoginReasonCode =
  | "OK"
  | "BAD_CREDENTIALS"
  | "ACCOUNT_DISABLED"
  | "RATE_LIMITED"
  | "INVALID_PAYLOAD"
  | "USER_LOGOUT"
  | "REGISTER_OK";

export type LoginAuditInput = {
  actorType: "admin" | "user";
  userId?: string | number | null;
  /** 原始用户名/邮箱：内部转换为安全摘要 identifierHash，不存明文密码 */
  identifier?: string | null;
  eventType: LoginEventType;
  result: LoginResult;
  reasonCode?: LoginReasonCode | string | null;
  authMethod?: string;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

/** 不可逆安全摘要（取前 16 位 hex，足以关联同一目标的暴力破解尝试） */
export function hashIdentifier(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return null;
  try {
    return createHmac("sha256", getSessionSecret())
      .update(`login-id:${s}`)
      .digest("hex")
      .slice(0, 16);
  } catch {
    return null;
  }
}

export function recordLoginEvent(input: LoginAuditInput): void {
  const occurredAt = new Date().toISOString();
  const identifierHash = hashIdentifier(input.identifier);
  const ua = input.userAgent ? input.userAgent.slice(0, 240) : null;
  const ip = input.ip && input.ip !== "unknown" ? input.ip.slice(0, 64) : null;

  try {
    getObsDb()
      .prepare(
        `INSERT INTO obs_login_events (
          occurred_at, actor_type, user_id, identifier_hash,
          event_type, result, reason_code, auth_method,
          ip, user_agent, request_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        occurredAt,
        input.actorType,
        input.userId !== undefined && input.userId !== null ? String(input.userId) : null,
        identifierHash,
        input.eventType,
        input.result,
        input.reasonCode ?? null,
        input.authMethod ?? "password",
        ip,
        ua,
        input.requestId ?? null
      );
  } catch (err) {
    logger.error("登录安全审计写入失败", {
      component: "login-audit",
      eventType: "audit.write_failed",
      requestId: input.requestId,
      error: err,
    });
  }
}
