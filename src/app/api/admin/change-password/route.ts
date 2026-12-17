import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ADMIN_COOKIE, requireAdmin, unauthorized } from "@/lib/auth";
import { verifyPassword, hashPassword, signToken } from "@/lib/crypto";
import { isSecureRequest } from "@/lib/cookie-secure";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  let body: { oldPassword?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const oldPassword = String(body.oldPassword ?? "");
  const newPassword = String(body.newPassword ?? "");
  if (newPassword.length < 6) {
    return NextResponse.json(
      { error: "新密码至少 6 位" },
      { status: 400 }
    );
  }

  const db = getDb();
  const admin = db
    .prepare("SELECT password_hash, token_version FROM admins WHERE id = ?")
    .get(session.id) as
    | { password_hash: string; token_version: number | null }
    | undefined;
  if (!admin || !verifyPassword(oldPassword, admin.password_hash)) {
    return NextResponse.json({ error: "原密码错误" }, { status: 401 });
  }

  const nextVersion = (admin.token_version ?? 0) + 1;
  db.prepare(
    "UPDATE admins SET password_hash = ?, token_version = ? WHERE id = ?"
  ).run(hashPassword(newPassword), nextVersion, session.id);

  logAdmin(session, "admin.password_change", session.username, null, getClientIp(req));

  const token = signToken({
    id: session.id,
    username: session.username,
    ver: nextVersion,
  });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 3600,
  });
  return res;
}