import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { normalizeEmailTheme, resetBuiltinTemplateById } from "@/lib/email-templates";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const tplId = Number(id);
  if (!Number.isFinite(tplId) || tplId <= 0) {
    return NextResponse.json({ error: "无效的模板 ID" }, { status: 400 });
  }

  let body: { name?: string; subject?: string; body?: string; theme?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const name = String(body.name ?? "").trim().slice(0, 80);
  const subject = String(body.subject ?? "").trim().slice(0, 200);
  const content = String(body.body ?? "").trim().slice(0, 10000);
  const theme = normalizeEmailTheme(body.theme, "brand");
  if (!name || !subject || !content) {
    return NextResponse.json(
      { error: "模板名称、主题和正文均不能为空" },
      { status: 400 }
    );
  }

  const db = getDb();
  const info = db
    .prepare(
      `UPDATE email_templates
          SET name = ?, subject = ?, body = ?, theme = ?, updated_at = datetime('now','localtime')
        WHERE id = ?`
    )
    .run(name, subject, content, theme, tplId);
  if (info.changes === 0) {
    return NextResponse.json({ error: "模板不存在" }, { status: 404 });
  }

  logAdmin(
    session,
    "email_template.update",
    name,
    `更新邮件模板 #${tplId}「${name}」（皮肤：${theme}）`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}

/** 恢复内置系统/告警模板为出厂默认文案与皮肤 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const tplId = Number(id);
  if (!Number.isFinite(tplId) || tplId <= 0) {
    return NextResponse.json({ error: "无效的模板 ID" }, { status: 400 });
  }

  const res = resetBuiltinTemplateById(tplId);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }

  logAdmin(
    session,
    "email_template.reset",
    res.name,
    `恢复内置模板 #${tplId}「${res.name}」为出厂默认`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, message: `已恢复「${res.name}」为默认文案` });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const tplId = Number(id);
  if (!Number.isFinite(tplId) || tplId <= 0) {
    return NextResponse.json({ error: "无效的模板 ID" }, { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT is_system, name FROM email_templates WHERE id = ?")
    .get(tplId) as { is_system: number; name: string } | undefined;
  if (!row) {
    return NextResponse.json({ error: "模板不存在" }, { status: 404 });
  }
  if (row.is_system) {
    return NextResponse.json(
      { error: "内置系统/告警模板不可删除，如需还原请点击「恢复默认」" },
      { status: 400 }
    );
  }

  db.prepare("DELETE FROM email_templates WHERE id = ?").run(tplId);

  logAdmin(
    session,
    "email_template.delete",
    `#${tplId}`,
    `删除邮件模板 #${tplId}「${row.name}」`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}
