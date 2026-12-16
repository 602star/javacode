import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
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

export async function GET() {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(*) FROM redeem_codes rc
                WHERE rc.project_id = p.id AND rc.status = 'unused') AS unused_codes_count,
              (SELECT COUNT(*) FROM access_grants g
                WHERE g.project_id = p.id
                  AND g.revoked = 0
                  AND (g.expires_at IS NULL OR g.expires_at > datetime('now','localtime'))
                  AND (g.max_downloads = 0 OR g.download_count < g.max_downloads)) AS active_grants_count
         FROM projects p
        ORDER BY p.sort_order DESC, p.updated_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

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

  return NextResponse.json({ projects });
}

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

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
        (id, title, summary, cover, tags, category, views, price, sort_order, video_id, status, updated_at,
         delivery_url, delivery_code, delivery_note, delivery_file, delivery_files, delivery_links,
         delivery_expire_days, delivery_max_downloads, demo_url, purchase_url, gallery, detail)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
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

/** 批量操作项目：批量上架 / 下架 / 修改分类 */
export async function PATCH(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  let body: { ids?: unknown; action?: string; category?: string };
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
      .prepare(`UPDATE projects SET status = ? WHERE id IN (${placeholders})`)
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

  if (action === "set_category") {
    const cat = String(body.category ?? "").trim();
    if (!cat) {
      return NextResponse.json({ error: "请选择目标分类" }, { status: 400 });
    }
    const r = db
      .prepare(`UPDATE projects SET category = ? WHERE id IN (${placeholders})`)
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

  return NextResponse.json({ error: "不支持的批量操作" }, { status: 400 });
}
