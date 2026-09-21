import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { parseProjectInput } from "@/lib/project-input";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM projects WHERE id = ?")
    .get(id) as { id: string } | undefined;
  if (!existing) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  const parsed = parseProjectInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const d = parsed.data;

  db.prepare(
    `UPDATE projects SET
      title = ?, summary = ?, cover = ?, tags = ?, category = ?,
      price = ?, video_id = ?, status = ?, updated_at = ?,
      delivery_url = ?, delivery_code = ?, delivery_note = ?, delivery_file = ?,
      delivery_expire_days = ?, delivery_max_downloads = ?,
      demo_url = ?, gallery = ?, detail = ?
     WHERE id = ?`
  ).run(
    d.title,
    d.summary,
    d.cover,
    d.tags,
    d.category,
    d.price,
    d.videoId,
    d.status,
    d.updatedAt,
    d.deliveryUrl,
    d.deliveryCode,
    d.deliveryNote,
    d.deliveryFile,
    d.deliveryExpireDays,
    d.deliveryMaxDownloads,
    d.demoUrl,
    d.gallery,
    d.detail,
    id
  );

  logAdmin(session, "project.update", id, d.title, getClientIp(req));
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const db = getDb();
  const row = db
    .prepare("SELECT title FROM projects WHERE id = ?")
    .get(id) as { title: string } | undefined;
  if (!row) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  db.prepare("DELETE FROM redeem_codes WHERE project_id = ?").run(id);
  db.prepare("DELETE FROM projects WHERE id = ?").run(id);

  logAdmin(session, "project.delete", id, row.title, getClientIp(req));
  return NextResponse.json({ ok: true });
}
