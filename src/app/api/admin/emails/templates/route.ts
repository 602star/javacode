import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, requireOperator, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function GET() {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const templates = db
    .prepare(
      "SELECT id, name, subject, body, created_at, updated_at FROM email_templates ORDER BY id DESC"
    )
    .all();
  return NextResponse.json({ templates });
}

export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: { name?: string; subject?: string; body?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const name = String(body.name ?? "").trim().slice(0, 80);
  const subject = String(body.subject ?? "").trim().slice(0, 200);
  const content = String(body.body ?? "").trim().slice(0, 10000);
  if (!name || !subject || !content) {
    return NextResponse.json(
      { error: "模板名称、主题和正文均不能为空" },
      { status: 400 }
    );
  }

  const db = getDb();
  const res = db
    .prepare(
      "INSERT INTO email_templates (name, subject, body) VALUES (?, ?, ?)"
    )
    .run(name, subject, content);

  logAdmin(
    session,
    "email_template.create",
    name,
    `创建邮件模板「${name}」`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
}
