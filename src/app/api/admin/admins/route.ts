import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireSuper } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function GET() {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, username, role, status, created_at, last_login_at, last_login_ip
       FROM admins ORDER BY
         CASE role WHEN 'super' THEN 0 ELSE 1 END, id`
    )
    .all();
  return NextResponse.json({ admins: rows, me: guard.session.id });
}

export async function POST(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: { username?: string; password?: string; role?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");
  const role =
    body.role === "super"
      ? "super"
      : body.role === "support"
        ? "support"
        : "admin";

  if (!username) {
    return NextResponse.json({ error: "用户名不能为空" }, { status: 400 });
  }
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    return NextResponse.json(
      { error: "用户名只能包含字母、数字、下划线、点和短横线，长度 3-32" },
      { status: 400 }
    );
  }
  if (password.length < 6) {
    return NextResponse.json({ error: "密码至少 6 位" }, { status: 400 });
  }

  const db = getDb();
  try {
    db.prepare(
      "INSERT INTO admins (username, password_hash, role, status) VALUES (?, ?, ?, 'active')"
    ).run(username, hashPassword(password), role);
  } catch {
    return NextResponse.json({ error: "用户名已存在" }, { status: 409 });
  }

  logAdmin(
    session,
    "admin.create",
    username,
    role === "super"
      ? "创建超级管理员"
      : role === "support"
        ? "创建售后客服"
        : "创建管理员",
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}