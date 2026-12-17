import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { requireAdmin, requireOperator, unauthorized } from "@/lib/auth";
import { normalizeDetail } from "@/lib/detail";
import { parseProjectInput } from "@/lib/project-input";
import {
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
} from "@/lib/delivery";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

function parseJsonArray(v: unknown): string[] {
  try {
    const arr = JSON.parse(String(v || "[]"));
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const isTrash = req.nextUrl.searchParams.get("trash") === "1";
  const db = getDb();
  const whereClause = isTrash
    ? "WHERE p.deleted_at IS NOT NULL"
    : "WHERE p.deleted_at IS NULL";
  const orderClause = isTrash
    ? "ORDER BY p.deleted_at DESC"
    : "ORDER BY p.sort_order DESC, p.updated_at DESC";

  const rows = db
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(*) FROM redeem_codes rc
                WHERE rc.project_id = p.id
                  AND rc.status = 'unused'
                  AND rc.issued_order_no IS NULL
                  AND (rc.expires_at IS NULL OR rc.expires_at > datetime('now','localtime'))) AS unused_codes_count,
              (SELECT COUNT(*) FROM access_grants g
                WHERE g.project_id = p.id
                  AND g.revoked = 0
                  AND (g.expires_at IS NULL OR g.expires_at > datetime('now','localtime'))
                  AND NOT (
                    g.max_downloads > 0 AND (
                      EXISTS (
                        SELECT 1 FROM grant_item_downloads gid
                         WHERE gid.grant_id = g.id AND gid.download_count >= g.max_downloads
                      )
                      OR (
                        NOT EXISTS (SELECT 1 FROM grant_item_downloads gid0 WHERE gid0.grant_id = g.id)
                        AND g.download_count >= g.max_downloads
                      )
                    )
                  )) AS active_grants_count
         FROM projects p
        ${whereClause}
        ${orderClause}`
    )
    .all() as Array<Record<string, unknown>>;

  const trashCount = (
    db
      .prepare("SELECT COUNT(*) AS c FROM projects WHERE deleted_at IS NOT NULL")
      .get() as { c: number }
  ).c;

  const projects = rows.map((r) => ({
    ...r,
    tags: parseJsonArray(r.tags),
    gallery: parseJsonArray(r.gallery),
    detail: normalizeDetail(r.detail),
    delivery_files: normalizeDeliveryFiles(
      r.delivery_files,
      typeof r.delivery_file === "string" ? r.delivery_file : null
    ),
    delivery_links: normalizeDeliveryLinks(
      r.delivery_links,
      typeof r.delivery_url === "string" ? r.delivery_url : null,
      typeof r.delivery_code === "string" ? r.delivery_code : null
    ),
  }));

  return NextResponse.json({ projects, trashCount });
}

export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const parsed = parseProjectInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const d = parsed.data;

  const id = String(body.id ?? "").trim() || String(Date.now());

  const db = getDb();
  try {
    db.prepare(
      `INSERT INTO projects
        (id, title, summary, cover, tags, category, views, price, promo_price, promo_ends_at, sort_order, video_id, status, updated_at,
         delivery_url, delivery_code, delivery_note, delivery_file, delivery_files, delivery_links,
         delivery_expire_days, delivery_max_downloads, demo_url, purchase_url, gallery, detail)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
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
      d.detail
    );
  } catch {
    return NextResponse.json(
      { error: "项目 ID 已存在，请更换" },
      { status: 409 }
    );
  }

  logAdmin(session, "project.create", id, d.title, getClientIp(req));
  // 新项目立即出现在首页与 sitemap
  revalidatePath("/");
  revalidatePath("/sitemap.xml");
  return NextResponse.json({ ok: true, id });
}

/** 批量操作项目：批量上架 / 下架 / 修改分类 / 改价 / 改交付限制 / 定时上架 */
export async function PATCH(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: {
    ids?: unknown;
    action?: string;
    category?: string;
    price?: string;
    deliveryExpireDays?: number | null;
    deliveryMaxDownloads?: number | null;
    publishAt?: string | null;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ids = Array.isArray(body.ids)
    ? Array.from(
        new Set(
          body.ids
            .map((x) => String(x ?? "").trim())
            .filter(Boolean)
        )
      ).slice(0, 200)
    : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: "请先选择至少一个项目" }, { status: 400 });
  }

  const action = String(body.action ?? "");
  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");

  if (action === "publish" || action === "unpublish") {
    const nextStatus = action === "publish" ? "published" : "draft";
    const r = db
      .prepare(
        `UPDATE projects SET status = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`
      )
      .run(nextStatus, ...ids);
    logAdmin(
      session,
      action === "publish" ? "project.bulk_publish" : "project.bulk_unpublish",
      `${ids.length} 个项目`,
      `批量${action === "publish" ? "上架" : "下架"}，影响 ${r.changes} 个项目`,
      getClientIp(req)
    );
    revalidatePath("/");
    revalidatePath("/sitemap.xml");
    return NextResponse.json({ ok: true, affected: r.changes });
  }

  if (action === "set_price") {
    const price = String(body.price ?? "").trim().slice(0, 32) || null;
    const r = db
      .prepare(
        `UPDATE projects SET price = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`
      )
      .run(price, ...ids);
    logAdmin(
      session,
      "project.bulk_price",
      `${ids.length} 个项目`,
      `批量改价为 ${price ?? "免费/面议"}，影响 ${r.changes} 个项目`,
      getClientIp(req)
    );
    revalidatePath("/");
    return NextResponse.json({ ok: true, affected: r.changes });
  }

  if (action === "set_delivery_limits") {
    const parseLimit = (v: unknown, max: number): number => {
      if (v === null || v === undefined || String(v).trim() === "") return 0;
      const n = Math.floor(Number(v));
      if (!Number.isFinite(n)) return 0;
      return Math.max(-1, Math.min(n, max));
    };
    const expireDays = parseLimit(body.deliveryExpireDays, 3650);
    const maxDownloads = parseLimit(body.deliveryMaxDownloads, 10000);
    const r = db
      .prepare(
        `UPDATE projects
            SET delivery_expire_days = ?, delivery_max_downloads = ?
          WHERE id IN (${placeholders}) AND deleted_at IS NULL`
      )
      .run(expireDays, maxDownloads, ...ids);
    const expireLabel =
      expireDays === -1 ? "永久有效" : expireDays === 0 ? "跟随站点默认" : `${expireDays} 天`;
    const maxLabel =
      maxDownloads === -1 ? "不限次" : maxDownloads === 0 ? "跟随站点默认" : `${maxDownloads} 次`;
    logAdmin(
      session,
      "project.bulk_delivery_limits",
      `${ids.length} 个项目`,
      `批量改交付限制（有效期 ${expireLabel} / 限次 ${maxLabel}），影响 ${r.changes} 个项目`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, affected: r.changes });
  }

  if (action === "set_publish_at") {
    const publishAt = String(body.publishAt ?? "").trim().slice(0, 32) || null;
    const r = db
      .prepare(
        `UPDATE projects SET publish_at = ?, status = 'published' WHERE id IN (${placeholders}) AND deleted_at IS NULL`
      )
      .run(publishAt, ...ids);
    logAdmin(
      session,
      "project.bulk_publish_at",
      `${ids.length} 个项目`,
      `批量设置定时上架：${publishAt ?? "立即上架"}`,
      getClientIp(req)
    );
    revalidatePath("/");
    return NextResponse.json({ ok: true, affected: r.changes });
  }

  if (action === "set_category") {
    const cat = String(body.category ?? "").trim();
    if (!cat) {
      return NextResponse.json({ error: "请选择目标分类" }, { status: 400 });
    }
    const r = db
      .prepare(
        `UPDATE projects SET category = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`
      )
      .run(cat, ...ids);
    logAdmin(
      session,
      "project.bulk_category",
      `${ids.length} 个项目`,
      `批量迁移分类至 ${cat}，影响 ${r.changes} 个项目`,
      getClientIp(req)
    );
    revalidatePath("/");
    return NextResponse.json({ ok: true, affected: r.changes });
  }

  if (action === "bulk_restore") {
    const r = db
      .prepare(
        `UPDATE projects SET deleted_at = NULL, status = 'draft' WHERE id IN (${placeholders}) AND deleted_at IS NOT NULL`
      )
      .run(...ids);
    logAdmin(
      session,
      "project.bulk_restore",
      `${ids.length} 个项目`,
      `批量从回收站恢复，影响 ${r.changes} 个项目`,
      getClientIp(req)
    );
    revalidatePath("/");
    revalidatePath("/sitemap.xml");
    return NextResponse.json({ ok: true, affected: r.changes });
  }

  if (action === "bulk_purge") {
    const targetRows = db
      .prepare(
        `SELECT id, title, delivery_file, delivery_files
           FROM projects
          WHERE id IN (${placeholders}) AND deleted_at IS NOT NULL`
      )
      .all(...ids) as Array<{
      id: string;
      title: string;
      delivery_file: string | null;
      delivery_files: string | null;
    }>;

    if (targetRows.length === 0) {
      return NextResponse.json({ ok: true, affected: 0 });
    }

    const targetIds = targetRows.map((r) => r.id);
    const targetPlaceholders = targetIds.map(() => "?").join(",");
    const candidateFiles = new Set<string>();
    for (const row of targetRows) {
      for (const f of normalizeDeliveryFiles(row.delivery_files, row.delivery_file)) {
        candidateFiles.add(f.path);
      }
    }

    db.transaction(() => {
      db.prepare(
        `UPDATE access_grants SET revoked = 1 WHERE project_id IN (${targetPlaceholders})`
      ).run(...targetIds);
      db.prepare(
        `DELETE FROM redeem_codes WHERE project_id IN (${targetPlaceholders})`
      ).run(...targetIds);
      db.prepare(
        `DELETE FROM project_changelogs WHERE project_id IN (${targetPlaceholders})`
      ).run(...targetIds);
      db.prepare(
        `DELETE FROM user_favorites WHERE project_id IN (${targetPlaceholders})`
      ).run(...targetIds);
      db.prepare(
        `DELETE FROM grant_renewal_requests WHERE project_id IN (${targetPlaceholders})`
      ).run(...targetIds);
      db.prepare(
        `DELETE FROM project_reviews WHERE project_id IN (${targetPlaceholders})`
      ).run(...targetIds);
      db.prepare(
        `DELETE FROM delivery_issue_reports WHERE project_id IN (${targetPlaceholders})`
      ).run(...targetIds);
      db.prepare(
        `DELETE FROM projects WHERE id IN (${targetPlaceholders}) AND deleted_at IS NOT NULL`
      ).run(...targetIds);
    })();

    const storageRoot = process.env.APP_STORAGE_DIR
      ? path.resolve(process.env.APP_STORAGE_DIR)
      : path.join(process.cwd(), "storage");
    const deliveryRoot = path.join(storageRoot, "delivery");

    if (candidateFiles.size > 0) {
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
        if (relPath.startsWith("delivery/shared/")) continue;
        const fileAbs = path.resolve(storageRoot, relPath);
        const rel = path.relative(deliveryRoot, fileAbs);
        if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
          try {
            fs.rmSync(/*turbopackIgnore: true*/ fileAbs, { force: true });
          } catch (e) {
            console.error("[cleanup] 批量彻底删除交付文件失败", fileAbs, e);
          }
        }
      }

      for (const tid of targetIds) {
        const projDir = path.join(deliveryRoot, tid);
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
    }

    const previewNames = targetRows
      .slice(0, 5)
      .map((r) => r.title)
      .join("、");
    logAdmin(
      session,
      "project.bulk_purge",
      `${targetRows.length} 个项目`,
      `批量彻底删除项目及专属交付文件：${previewNames}${targetRows.length > 5 ? " 等" : ""}`,
      getClientIp(req),
      "warn"
    );
    revalidatePath("/");
    revalidatePath("/sitemap.xml");
    return NextResponse.json({ ok: true, affected: targetRows.length });
  }

  return NextResponse.json({ error: "不支持的批量操作" }, { status: 400 });
}
