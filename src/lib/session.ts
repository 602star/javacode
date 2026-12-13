import { createHmac, timingSafeEqual } from "node:crypto";
import { getSessionSecret } from "./secret";

// 前台用户会话。
// 说明：与后台管理员会话（lib/crypto.ts）使用同一套 HMAC 签名字段，
// 密钥统一由 lib/secret.ts 解析 —— 两类 cookie 的载荷不同，互不影响。
// 生产环境请通过 ADMIN_SESSION_SECRET 提供稳定密钥，否则重启后会话失效。

export const USER_COOKIE = "user_token";
export const USER_SESSION_TTL_MS = 30 * 24 * 3600 * 1000; // 30 天

const getSecret = getSessionSecret;

function sign(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", getSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function unsign<T extends { exp: number }>(token: string): T | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;

  const expected = createHmac("sha256", getSecret()).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload as T;
  } catch {
    return null;
  }
}

export type UserSessionPayload = {
  uid: number;
  email: string;
  exp: number;
  ver?: number;
};

export function signUserToken(
  payload: { uid: number; email: string; ver?: number },
  ttlMs = USER_SESSION_TTL_MS
): string {
  return sign({ ...payload, exp: Date.now() + ttlMs });
}

export function verifyUserToken(
  token: string | undefined | null
): UserSessionPayload | null {
  if (!token) return null;
  return unsign<UserSessionPayload>(token);
}
