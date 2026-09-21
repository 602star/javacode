import { getDb } from "./db";
import { hashPassword, verifyPassword } from "./crypto";

export type UserRow = {
  id: number;
  email: string;
  password_hash: string;
  nickname: string | null;
  status: string;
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
