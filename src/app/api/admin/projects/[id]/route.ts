import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { parseProjectInput } from "@/lib/project-input";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

/** 项目变更后刷新受影响的缓存页面（首页列表、详情、sitemap） */
function revalidateProject(id: string) {
  revalidatePath("/");
  revalidatePath(`/project/${id}`);
  revalidatePath("/sitemap.xml");
}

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
    .prepare("SELECT id, status FROM projects WHERE id = ?")
    .get(id) as { id: string; status: string } | undefined;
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
      price = ?, sort_order = ?, video_id = ?, status = ?, updated_at = ?,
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
    d.sortOrder,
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

  const statusNote =
    existing.status !== d.status
      ? d.status === "published"
        ? "（上架）"
        : "（下架）"
      : "";
  logAdmin(session, "project.update", id, `${d.title}${statusNote}`, getClientIp(req));
  revalidateProject(id);
  return NextResponse.json({ ok: true });
}

/** 快捷上架 / 下架：仅改 status，不刷新 updated_at，避免误改首页排序 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  let body: { status?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const nextStatus = body.status;
  if (nextStatus !== "published" && nextStatus !== "draft") {
    return NextResponse.json({ error: "无效的项目状态" }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id, title, status FROM projects WHERE id = ?")
    .get(id) as { id: string; title: string; status: string } | undefined;
  if (!existing) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  if (existing.status !== nextStatus) {
    db.prepare("UPDATE projects SET status = ? WHERE id = ?").run(
      nextStatus,
      id
    );
    logAdmin(
      session,
      nextStatus === "published" ? "project.publish" : "project.unpublish",
      id,
      existing.title,
      getClientIp(req)
    );
    revalidateProject(id);
  }

  return NextResponse.json({ ok: true, status: nextStatus });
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
    .prepare("SELECT title, delivery_file FROM projects WHERE id = ?")
    .get(id) as { title: string; delivery_file: string | null } | undefined;
  if (!row) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  // 先落库（一个事务）：撤销凭证 + 清兑换码 + 删项目，避免半成品。
  // 只删 redeem_codes 而不管 access_grants 会留下「孤儿凭证」：
  // 用户手上的下载链接变成永久死链，后台凭证列表持续堆积无法解释的记录。
  db.transaction(() => {
    db.prepare("UPDATE access_grants SET revoked = 1 WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM redeem_codes WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  })();

  // 再删磁盘文件（失败只记日志，不回滚数据库）
  // 既清理 delivery/<id> 目录，也精准清理 delivery_file 实际文件（如新建时落在 delivery/unassigned/ 下的文件）
  const storageRoot = process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR)
    : path.join(process.cwd(), "storage");
  const deliveryRoot = path.join(storageRoot, "delivery");

  if (row.delivery_file) {
    const fileAbs = path.resolve(storageRoot, row.delivery_file);
    const rel = path.relative(deliveryRoot, fileAbs);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
      try {
        fs.rmSync(/*turbopackIgnore: true*/ fileAbs, { force: true });
      } catch (e) {
        console.error("[cleanup] 交付文件删除失败", fileAbs, e);
      }
    }
    const dir = path.join(deliveryRoot, id);
    try {
      fs.rmSync(/*turbopackIgnore: true*/ dir, { recursive: true, force: true });
    } catch (e) {
      console.error("[cleanup] 交付目录删除失败", dir, e);
    }
  }

  logAdmin(session, "project.delete", id, row.title, getClientIp(req));
  revalidateProject(id);
  return NextResponse.json({ ok: true });
}
