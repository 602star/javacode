import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { verifyToken } from "./crypto";
import type { SessionPayload } from "./crypto";
import { getDb } from "./db";

export const ADMIN_COOKIE = "admin_token";

export type AdminRole = "super" | "admin" | "support";

/** 已经过数据库校验的管理员身份 */
export type AdminSession = SessionPayload & {
  role: AdminRole;
  status: string;
};

/**
 * 校验会话。
 *
 * 不只验签名，还回查数据库确认账号仍然存在、未被停用，且 token 版本一致。
 * 角色也从库里取最新值，这样改角色 / 停用账号可立即生效，
 * 不必等 7 天 token 过期；改密码会自增 token_version，令旧 token 立即失效。
 */
export async function getSession(): Promise<AdminSession | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;

  const payload = verifyToken(token);
  if (!payload) return null;

  try {
    const row = getDb()
      .prepare(
        "SELECT id, username, role, status, token_version FROM admins WHERE id = ?"
      )
      .get(payload.id) as
      | {
          id: number;
          username: string;
          role: string;
          status: string;
          token_version: number | null;
        }
      | undefined;
    // 账号已被删除 / 停用 → 会话立即失效
    if (!row || row.status !== "active") return null;

    // 版本不一致 → 该 token 已被改密码 / 重置密码作废
    if ((payload.ver ?? 0) !== (row.token_version ?? 0)) return null;

    const role: AdminRole =
      row.role === "super"
        ? "super"
        : row.role === "support"
          ? "support"
          : "admin";
    return {
      ...payload,
      username: row.username,
      role,
      status: row.status,
    };
  } catch {
    return null;
  }
}

export async function requireAdmin(): Promise<AdminSession | null> {
  return getSession();
}

/** 是否超管（管理员管理、站点设置等敏感操作） */
export function isSuper(admin: AdminSession | null): boolean {
  return admin?.role === "super";
}

/**
 * 需要运营及以上权限（super / admin），拦截仅限售后的 support 客服角色。
 */
export async function requireOperator(): Promise<
  { error: NextResponse } | { session: AdminSession }
> {
  const session = await getSession();
  if (!session) return { error: unauthorized() };
  if (session.role === "support") {
    return { error: forbidden("售后客服角色无权执行此操作，需要管理员权限") };
  }
  return { session };
}

/**
 * 需要超管权限的接口守卫。
 * 返回 null 表示通过；否则返回应直接返回的响应。
 */
export async function requireSuper(): Promise<
  { error: NextResponse } | { session: AdminSession }
> {
  const session = await getSession();
  if (!session) return { error: unauthorized() };
  if (session.role !== "super") return { error: forbidden() };
  return { session };
}

export function unauthorized() {
  return NextResponse.json({ error: "未登录或登录已过期" }, { status: 401 });
}

export function forbidden(message = "需要超级管理员权限") {
  return NextResponse.json({ error: message }, { status: 403 });
}