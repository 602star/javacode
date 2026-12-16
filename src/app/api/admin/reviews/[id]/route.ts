import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const reviewId = Number(id);
  if (!Number.isFinite(reviewId) || reviewId <= 0) {
    return NextResponse.json({ error: "无效的评价 ID" }, { status: 400 });
  }

  let body: { status?: string; adminReply?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT id, project_id, status, admin_reply FROM project_reviews WHERE id = ?")
    .get(reviewId) as
    | {
        id: number;
        project_id: string;
        status: string;
        admin_reply: string | null;
      }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "评价不存在" }, { status: 404 });
  }

  const nextStatus =
    body.status === "published" || body.status === "hidden"
      ? body.status
      : row.status;

  if (body.adminReply !== undefined) {
    const replyText = String(body.adminReply).trim().slice(0, 1000) || null;
    db.prepare(
      `UPDATE project_reviews
          SET status = ?,
              admin_reply = ?,
              admin_reply_at = CASE WHEN ? IS NOT NULL THEN datetime('now','localtime') ELSE NULL END
        WHERE id = ?`
    ).run(nextStatus, replyText, replyText, reviewId);
  } else {
    db.prepare("UPDATE project_reviews SET status = ? WHERE id = ?").run(
      nextStatus,
      reviewId
    );
  }

  revalidatePath(`/project/${row.project_id}`);

  logAdmin(
    session,
    "review.update",
    `#${reviewId}`,
    `更新项目「${row.project_id}」评价 #${reviewId}（状态：${nextStatus}${body.adminReply !== undefined ? "，已更新官方回复" : ""}）`,
    getClientIp(req)
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const reviewId = Number(id);
  if (!Number.isFinite(reviewId) || reviewId <= 0) {
    return NextResponse.json({ error: "无效的评价 ID" }, { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT id, project_id FROM project_reviews WHERE id = ?")
    .get(reviewId) as { id: number; project_id: string } | undefined;
  if (!row) {
    return NextResponse.json({ error: "评价不存在" }, { status: 404 });
  }

  db.prepare("DELETE FROM project_reviews WHERE id = ?").run(reviewId);
  revalidatePath(`/project/${row.project_id}`);

  logAdmin(
    session,
    "review.delete",
    `#${reviewId}`,
    `删除项目「${row.project_id}」的评价 #${reviewId}`,
    getClientIp(req)
  );

  return NextResponse.json({ ok: true });
}
