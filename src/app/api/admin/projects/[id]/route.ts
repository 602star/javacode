import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import { parseProjectInput } from "@/lib/project-input";
import { normalizeDeliveryFiles } from "@/lib/delivery";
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
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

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
      price = ?, promo_price = ?, promo_ends_at = ?, sort_order = ?, video_id = ?, status = ?, updated_at = ?,
      delivery_url = ?, delivery_code = ?, delivery_note = ?, delivery_file = ?,
      delivery_files = ?, delivery_links = ?,
      delivery_expire_days = ?, delivery_max_downloads = ?,
      demo_url = ?, purchase_url = ?, gallery = ?, detail = ?
     WHERE id = ?`
  ).run(
    d.title,
    d.summary,
    d.cover,
    d.tags,
    d.category,
    d.price,
    d.promoPrice,
    d.promoEndsAt,
    d.sortOrder,
    d.videoId,
    d.status,
    d.updatedAt,
    d.deliveryUrl,
    d.deliveryCode,
    d.deliveryNote,
    d.deliveryFile,
    d.deliveryFiles,
    d.deliveryLinks,
    d.deliveryExpireDays,
    d.deliveryMaxDownloads,
    d.demoUrl,
    d.purchaseUrl,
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
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  let body: { status?: unknown; action?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();

  // 从回收站恢复项目（恢复后保持草稿状态，避免未经确认直接对外上架）
  if (body.action === "restore") {
    const existing = db
      .prepare("SELECT id, title, deleted_at FROM projects WHERE id = ?")
      .get(id) as
      | { id: string; title: string; deleted_at: string | null }
      | undefined;
    if (!existing) {
      return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    }
    db.prepare(
      "UPDATE projects SET deleted_at = NULL, status = 'draft' WHERE id = ?"
    ).run(id);
    logAdmin(
      session,
      "project.restore",
      id,
      `从回收站恢复项目：${existing.title}`,
      getClientIp(req)
    );
    revalidateProject(id);
    return NextResponse.json({ ok: true, restored: true });
  }

  const nextStatus = body.status;
  if (nextStatus !== "published" && nextStatus !== "draft") {
    return NextResponse.json({ error: "无效的项目状态" }, { status: 400 });
  }

  const existing = db
    .prepare("SELECT id, title, status FROM projects WHERE id = ? AND deleted_at IS NULL")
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
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const permanent = req.nextUrl.searchParams.get("permanent") === "1";
  const db = getDb();
  const row = db
    .prepare(
      "SELECT title, delivery_file, delivery_files, deleted_at FROM projects WHERE id = ?"
    )
    .get(id) as
    | {
        title: string;
        delivery_file: string | null;
        delivery_files: string | null;
        deleted_at: string | null;
      }
    | undefined;
  if (!row) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  // 默认执行软删除：移入回收站并自动下架，保留全部关联记录与磁盘文件，支持随时恢复
  if (!permanent) {
    db.prepare(
      "UPDATE projects SET deleted_at = datetime('now','localtime'), status = 'draft' WHERE id = ?"
    ).run(id);
    logAdmin(
      session,
      "project.trash",
      id,
      `移入回收站：${row.title}`,
      getClientIp(req)
    );
    revalidateProject(id);
    return NextResponse.json({ ok: true, trashed: true });
  }

  const candidateFiles = normalizeDeliveryFiles(
    row.delivery_files,
    row.delivery_file
  ).map((f) => f.path);

  // 先落库（一个事务）：撤销凭证 + 清兑换码 + 删项目，避免半成品。
  // 只删 redeem_codes 而不管 access_grants 会留下「孤儿凭证」：
  // 用户手上的下载链接变成永久死链，后台凭证列表持续堆积无法解释的记录。
  db.transaction(() => {
    db.prepare("UPDATE access_grants SET revoked = 1 WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM redeem_codes WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM project_changelogs WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM user_favorites WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM grant_renewal_requests WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM project_reviews WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM delivery_issue_reports WHERE project_id = ?").run(id);
    db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  })();

  // 再删磁盘文件（失败只记日志，不回滚数据库）
  // 支持跨项目复用共享文件：删除前必须检查是否仍有其他项目引用同一路径，绝不误删共享资源！
  const storageRoot = process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR)
    : path.join(process.cwd(), "storage");
  const deliveryRoot = path.join(storageRoot, "delivery");

  if (candidateFiles.length > 0) {
    const otherRows = db
      .prepare("SELECT delivery_file, delivery_files FROM projects")
      .all() as Array<{
      delivery_file: string | null;
      delivery_files: string | null;
    }>;
    const stillUsed = new Set<string>();
    for (const o of otherRows) {
      for (const f of normalizeDeliveryFiles(o.delivery_files, o.delivery_file)) {
        stillUsed.add(f.path);
      }
    }

    for (const relPath of candidateFiles) {
      if (stillUsed.has(relPath)) continue;
      // 通用共享目录 delivery/shared/ 的文件保留给后续项目复用，需清理时走系统维护孤儿清理
      if (relPath.startsWith("delivery/shared/")) continue;
      const fileAbs = path.resolve(storageRoot, relPath);
      const rel = path.relative(deliveryRoot, fileAbs);
      if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
        try {
          fs.rmSync(/*turbopackIgnore: true*/ fileAbs, { force: true });
        } catch (e) {
          console.error("[cleanup] 交付文件删除失败", fileAbs, e);
        }
      }
    }

    // 若专属目录 delivery/<id> 已空，顺手清理空目录
    const projDir = path.join(deliveryRoot, id);
    try {
      if (
        fs.existsSync(/*turbopackIgnore: true*/ projDir) &&
        fs.readdirSync(/*turbopackIgnore: true*/ projDir).length === 0
      ) {
        fs.rmdirSync(/*turbopackIgnore: true*/ projDir);
      }
    } catch {
      // ignore
    }
  }

  logAdmin(
    session,
    "project.purge",
    id,
    `彻底删除项目及专属交付文件：${row.title}`,
    getClientIp(req),
    "warn"
  );
  revalidateProject(id);
  return NextResponse.json({ ok: true, purged: true });
}
