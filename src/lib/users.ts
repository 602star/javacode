import { createHash, randomBytes } from "node:crypto";
import { getDb } from "./db";
import { hashPassword, verifyPassword } from "./crypto";

export type UserRow = {
  id: number;
  email: string;
  password_hash: string;
  nickname: string | null;
  status: string;
  token_version?: number;
  created_at: string;
  last_login_at: string | null;
};

export type PublicUser = {
  id: number;
  email: string;
  nickname: string | null;
  created_at: string;
};

export const MIN_PASSWORD_LENGTH = 6;

export function normalizeEmail(v: unknown): string {
  return String(v ?? "")
    .trim()
    .toLowerCase();
}

export function isValidEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export function toPublicUser(u: UserRow): PublicUser {
  return {
    id: u.id,
    email: u.email,
    nickname: u.nickname,
    created_at: u.created_at,
  };
}

export function findUserByEmail(email: string): UserRow | undefined {
  return getDb()
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(normalizeEmail(email)) as UserRow | undefined;
}

export function getUserById(id: number): UserRow | undefined {
  return getDb().prepare("SELECT * FROM users WHERE id = ?").get(id) as
    | UserRow
    | undefined;
}

export type CreateUserResult =
  | { ok: true; user: UserRow }
  | { ok: false; error: string };

export function createUser(
  emailRaw: unknown,
  password: unknown,
  nickname?: unknown
): CreateUserResult {
  const email = normalizeEmail(emailRaw);
  const pass = String(password ?? "");

  if (!isValidEmail(email)) return { ok: false, error: "邮箱格式不正确" };
  if (pass.length < MIN_PASSWORD_LENGTH)
    return { ok: false, error: `密码至少 ${MIN_PASSWORD_LENGTH} 位` };
  if (findUserByEmail(email))
    return { ok: false, error: "该邮箱已注册，请直接登录" };

  const nick = String(nickname ?? "").trim() || null;
  const db = getDb();
  const info = db
    .prepare(
      "INSERT INTO users (email, password_hash, nickname) VALUES (?, ?, ?)"
    )
    .run(email, hashPassword(pass), nick);

  const user = getUserById(Number(info.lastInsertRowid));
  if (!user) return { ok: false, error: "注册失败，请重试" };
  return { ok: true, user };
}

export function verifyUserLogin(
  emailRaw: unknown,
  password: unknown
): UserRow | null {
  const user = findUserByEmail(String(emailRaw ?? ""));
  if (!user) return null;
  if (user.status !== "active") return null;
  if (!verifyPassword(String(password ?? ""), user.password_hash)) return null;
  return user;
}

export function touchUserLogin(id: number): void {
  try {
    getDb()
      .prepare(
        "UPDATE users SET last_login_at = datetime('now','localtime') WHERE id = ?"
      )
      .run(id);
  } catch {
    // 登录时间更新失败不影响登录
  }
}

export function updateUserNickname(
  userId: number,
  nickname: unknown
): { ok: true; nickname: string | null } | { ok: false; error: string } {
  const nick = String(nickname ?? "").trim();
  if (nick.length > 32) {
    return { ok: false, error: "昵称最多 32 个字符" };
  }
  const value = nick || null;
  getDb()
    .prepare("UPDATE users SET nickname = ? WHERE id = ?")
    .run(value, userId);
  return { ok: true, nickname: value };
}

export function changeUserPassword(
  userId: number,
  currentPassword: string,
  newPassword: string
): { ok: true; tokenVersion: number } | { ok: false; error: string } {
  const user = getUserById(userId);
  if (!user || user.status !== "active") {
    return { ok: false, error: "账号状态异常" };
  }
  if (!verifyPassword(currentPassword, user.password_hash)) {
    return { ok: false, error: "当前密码不正确" };
  }
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `新密码至少 ${MIN_PASSWORD_LENGTH} 位` };
  }
  if (newPassword === currentPassword) {
    return { ok: false, error: "新密码不能与当前密码相同" };
  }
  const nextVer = (user.token_version ?? 0) + 1;
  getDb()
    .prepare(
      "UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?"
    )
    .run(hashPassword(newPassword), nextVer, userId);
  return { ok: true, tokenVersion: nextVer };
}

function hashResetToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function localDateTimeOffset(ms: number): string {
  const d = new Date(Date.now() + ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  );
}

/** 生成一次性密码重置令牌（默认 30 分钟有效），数据库仅保存 SHA-256 哈希 */
export function createPasswordResetToken(
  userId: number,
  ttlMinutes = 30
): { token: string; expiresAt: string } {
  const raw = randomBytes(32).toString("hex");
  const tokenHash = hashResetToken(raw);
  const expiresAt = localDateTimeOffset(ttlMinutes * 60 * 1000);
  const db = getDb();
  // 使该用户此前未使用的旧重置链接失效
  db.prepare(
    "UPDATE password_reset_tokens SET used_at = datetime('now','localtime') WHERE user_id = ? AND used_at IS NULL"
  ).run(userId);
  db.prepare(
    `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
     VALUES (?, ?, ?)`
  ).run(userId, tokenHash, expiresAt);
  return { token: raw, expiresAt };
}

export function consumePasswordResetToken(
  rawToken: string,
  newPassword: string
): { ok: true; user: UserRow } | { ok: false; error: string } {
  const token = rawToken.trim();
  if (!token) return { ok: false, error: "重置链接无效" };
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `新密码至少 ${MIN_PASSWORD_LENGTH} 位` };
  }

  const db = getDb();
  const tokenHash = hashResetToken(token);
  const row = db
    .prepare(
      `SELECT id, user_id, expires_at, used_at
         FROM password_reset_tokens
        WHERE token_hash = ?`
    )
    .get(tokenHash) as
    | { id: number; user_id: number; expires_at: string; used_at: string | null }
    | undefined;

  if (!row) return { ok: false, error: "重置链接无效或已失效" };
  if (row.used_at) return { ok: false, error: "该重置链接已被使用，请重新申请" };
  if (row.expires_at <= localDateTimeOffset(0)) {
    return { ok: false, error: "重置链接已过期，请重新申请" };
  }

  const user = getUserById(row.user_id);
  if (!user || user.status !== "active") {
    return { ok: false, error: "账号不存在或已被禁用" };
  }

  const nextVer = (user.token_version ?? 0) + 1;
  const committed = db.transaction(() => {
    const r = db
      .prepare(
        `UPDATE password_reset_tokens
            SET used_at = datetime('now','localtime')
          WHERE id = ? AND used_at IS NULL`
      )
      .run(row.id);
    if (r.changes === 0) return false;
    db.prepare(
      "UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?"
    ).run(hashPassword(newPassword), nextVer, user.id);
    return true;
  })();

  if (!committed) return { ok: false, error: "该重置链接已被使用，请重新申请" };
  return { ok: true, user: { ...user, token_version: nextVer } };
}
