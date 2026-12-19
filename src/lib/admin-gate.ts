import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getSetting } from "./settings";

/**
 * 后台安全入口（Safe Entry Gate，1Panel / 宝塔同款机制）。
 *
 * - 当配置了 admin_safe_path（站点设置或环境变量 ADMIN_SAFE_PATH）时：
 *   1. 未持有效入口 Cookie 且未登录的访客直接访问 /admin、/admin/login、/api/admin/login
 *      一律返回 404 Not Found，扫描器无法探测后台存在；
 *   2. 管理员访问 /admin-gate/<安全入口> 校验通过后签发 HttpOnly 入口 Cookie（30 天有效）
 *      并自动跳转 /admin/login；
 *   3. 修改安全入口后，旧入口 Cookie 立即失效；
 *   4. 应急逃生：部署环境变量 ADMIN_SAFE_PATH_DISABLE=true 可临时关闭安全入口拦截。
 */

export const ADMIN_GATE_COOKIE = "admin_gate";
export const ADMIN_GATE_TTL_SEC = 30 * 24 * 60 * 60;

const SAFE_PATH_RE = /^[a-zA-Z0-9_-]{4,48}$/;

function getGateSecret(): string {
  return process.env.ADMIN_SESSION_SECRET || "codenice-admin-gate-fallback-secret";
}

export function normalizeAdminSafePath(raw: unknown): string {
  const s = String(raw ?? "").trim().replace(/^\/+|\/+$/g, "");
  return SAFE_PATH_RE.test(s) ? s : "";
}

export function getAdminSafePath(): string {
  if (process.env.ADMIN_SAFE_PATH_DISABLE === "true") return "";
  const envVal = normalizeAdminSafePath(process.env.ADMIN_SAFE_PATH);
  if (envVal) return envVal;
  return normalizeAdminSafePath(getSetting("admin_safe_path"));
}

export function signAdminGateCookie(safePath: string): string {
  return crypto
    .createHmac("sha256", getGateSecret())
    .update(`admin-gate:${safePath}`)
    .digest("hex")
    .slice(0, 40);
}

export function verifyAdminGateToken(
  cookieVal: string | undefined | null,
  safePath: string
): boolean {
  if (!safePath) return true;
  const val = (cookieVal || "").trim();
  if (!val) return false;
  const expected = signAdminGateCookie(safePath);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(val, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function matchAdminSafePath(candidate: string): boolean {
  const configured = getAdminSafePath();
  if (!configured) return false;
  const a = Buffer.from(configured, "utf8");
  const b = Buffer.from(candidate.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function hasValidAdminGate(): Promise<boolean> {
  const safePath = getAdminSafePath();
  if (!safePath) return true;
  const jar = await cookies();
  return verifyAdminGateToken(jar.get(ADMIN_GATE_COOKIE)?.value, safePath);
}

export function adminGateCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: ADMIN_GATE_TTL_SEC,
  };
}
