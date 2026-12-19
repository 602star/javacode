import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, requireOperator, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { normalizeEmailTheme } from "@/lib/email-templates";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const templates = db
    .prepare(
      `SELECT id, code, name, category, theme, is_system, variables_hint, subject, body, created_at, updated_at
         FROM email_templates
        ORDER BY CASE category WHEN 'system' THEN 1 WHEN 'alert' THEN 2 ELSE 3 END ASC, id ASC`
    )
    .all();
  return NextResponse.json({ templates });
}

export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: {
    name?: string;
    subject?: string;
    body?: string;
    category?: string;
    theme?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const name = String(body.name ?? "").trim().slice(0, 80);
  const subject = String(body.subject ?? "").trim().slice(0, 200);
  const content = String(body.body ?? "").trim().slice(0, 10000);
  const category =
    body.category === "system" || body.category === "alert"
      ? body.category
      : "marketing";
  const theme = normalizeEmailTheme(body.theme, "brand");

  if (!name || !subject || !content) {
    return NextResponse.json(
      { error: "模板名称、主题和正文均不能为空" },
      { status: 400 }
    );
  }

  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO email_templates (name, category, theme, is_system, subject, body)
       VALUES (?, ?, ?, 0, ?, ?)`
    )
    .run(name, category, theme, subject, content);

  logAdmin(
    session,
    "email_template.create",
    name,
    `创建邮件模板「${name}」（皮肤：${theme}）`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
}
