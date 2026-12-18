import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHmac,
  createHash,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { getSessionSecret } from "./secret";

// —— 签名密钥 ——
// 统一由 lib/secret.ts 解析：密钥必须跨构建 chunk 一致，
// 否则「签发 token 的模块」与「校验 token 的模块」会各持一份随机值。
const getSecret = getSessionSecret;

// —— 密码哈希（scrypt，零额外依赖）——

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const check = scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hash, "hex");
  if (check.length !== storedBuf.length) return false;
  return timingSafeEqual(check, storedBuf);
}

// —— 通用签名 / 校验 ——

function sign(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", getSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function unsign<T extends { exp: number }>(token: string): T | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;

  const expected = createHmac("sha256", getSecret())
    .update(body)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) {
      return null;
    }
    return payload as T;
  } catch {
    return null;
  }
}

// —— 管理员会话 Token ——

export type SessionPayload = {
  id: number;
  username: string;
  exp: number;
  /**
   * 会话版本号，与 admins.token_version 对应。
   * 改密码 / 重置密码时服务端自增该列，使此前签发的所有 token 立即失效。
   * 旧 token 无此字段时视为 0，与历史库默认值一致。
   */
  ver?: number;
};

export function signToken(
  payload: { id: number; username: string; ver?: number },
  ttlMs = 7 * 24 * 3600 * 1000
): string {
  return sign({ ...payload, exp: Date.now() + ttlMs });
}

export function verifyToken(token: string): SessionPayload | null {
  return unsign<SessionPayload>(token);
}

// —— 兑换领取凭证 ——
// 兑换成功后写入签名 cookie，凭它才能在项目页看到交付内容。

export const GRANT_TTL_MS = 30 * 24 * 3600 * 1000; // 30 天

export function grantCookieName(projectId: string): string {
  // cookie 名只允许 token 安全字符
  return `grant_${projectId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
}

export function signGrant(
  projectId: string,
  ttlMs = GRANT_TTL_MS
): string {
  return sign({ p: projectId, exp: Date.now() + ttlMs });
}

export function verifyGrant(
  projectId: string,
  token: string | undefined | null
): boolean {
  if (!token) return false;
  const payload = unsign<{ p: string; exp: number }>(token);
  return !!payload && payload.p === projectId;
}

// —— 对称加密（AES-256-GCM，用于将敏感凭据加密落库）——

const SECRET_BOX_PREFIX = "enc:v1:";

function deriveSecretBoxKey(): Buffer {
  return createHash("sha256")
    .update(`codenice:secret-box:v1:${getSecret()}`)
    .digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveSecretBoxKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${SECRET_BOX_PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(ciphertext: string | null | undefined): string | null {
  if (!ciphertext || !ciphertext.startsWith(SECRET_BOX_PREFIX)) return null;
  const parts = ciphertext.slice(SECRET_BOX_PREFIX.length).split(".");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const data = Buffer.from(parts[2], "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", deriveSecretBoxKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
