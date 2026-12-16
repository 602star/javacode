import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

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
  const info = db
    .prepare(
      `UPDATE email_templates
          SET name = ?, subject = ?, body = ?, updated_at = datetime('now','localtime')
        WHERE id = ?`
    )
    .run(name, subject, content, tplId);
  if (info.changes === 0) {
    return NextResponse.json({ error: "模板不存在" }, { status: 404 });
  }

  logAdmin(
    session,
    "email_template.update",
    name,
    `更新邮件模板 #${tplId}「${name}」`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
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
  const info = db
    .prepare("DELETE FROM email_templates WHERE id = ?")
    .run(tplId);
  if (info.changes === 0) {
    return NextResponse.json({ error: "模板不存在" }, { status: 404 });
  }

  logAdmin(
    session,
    "email_template.delete",
    `#${tplId}`,
    `删除邮件模板 #${tplId}`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}
