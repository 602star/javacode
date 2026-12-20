import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin, requireOperator, unauthorized } from "@/lib/auth";
import { parseProjectInput } from "@/lib/project-input";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import {
  bulkRestoreProjects,
  bulkEditTags,
  bulkUpdateCategory,
  bulkUpdateDeliveryLimits,
  bulkUpdatePrice,
  bulkUpdatePublishAt,
  bulkUpdateStatus,
  createProject,
  listAdminProjects,
  purgeProjects,
} from "@/lib/projects-repo";

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const isTrash = req.nextUrl.searchParams.get("trash") === "1";
  const { projects, trashCount } = listAdminProjects(isTrash);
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

  if (!createProject(id, d)) {
    return NextResponse.json({ error: "项目 ID 已存在，请更换" }, { status: 409 });
  }

  logAdmin(session, "project.create", id, d.title, getClientIp(req));
  revalidatePath("/");
  revalidatePath("/sitemap.xml");
  return NextResponse.json({ ok: true, id });
}

/** 批量操作项目：批量上架 / 下架 / 修改分类 / 改价 / 改交付限制 / 定时上架 / 恢复 / 彻底删除 */
export async function PATCH(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: {
    ids?: unknown;
    action?: string;
    category?: string;
    mode?: unknown;
    tags?: unknown;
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
    ? Array.from(new Set(body.ids.map((x) => String(x ?? "").trim()).filter(Boolean))).slice(0, 200)
    : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: "请先选择至少一个项目" }, { status: 400 });
  }

  const action = String(body.action ?? "");
  const ip = getClientIp(req);

  if (action === "publish" || action === "unpublish") {
    const affected = bulkUpdateStatus(ids, action === "publish" ? "published" : "draft");
    logAdmin(
      session,
      action === "publish" ? "project.bulk_publish" : "project.bulk_unpublish",
      `${ids.length} 个项目`,
      `批量${action === "publish" ? "上架" : "下架"}，影响 ${affected} 个项目`,
      ip
    );
    revalidatePath("/");
    revalidatePath("/sitemap.xml");
    return NextResponse.json({ ok: true, affected });
  }

  if (action === "edit_tags") {
    const mode = body.mode;
    if (mode !== "add" && mode !== "remove" && mode !== "replace") {
      return NextResponse.json({ error: "无效的标签操作" }, { status: 400 });
    }
    if (Array.isArray(body.ids) && body.ids.length > 200) {
      return NextResponse.json({ error: "每次最多修改 200 个项目" }, { status: 400 });
    }
    const tags = Array.isArray(body.tags)
      ? [...new Set(body.tags.map((t) => typeof t === "string" ? t.trim() : ""))] : [];
    if (!tags.length || tags.length > 30 || tags.some((t) => !t || t === "全部" || t.length > 30)) {
      return NextResponse.json({ error: "请提供 1 至 30 个有效标签，每项最多 30 字" }, { status: 400 });
    }
    const result = bulkEditTags(ids, mode, tags);
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
    logAdmin(session, "project.bulk_tags", `${ids.length} 个项目`, `${mode} · 修改 ${result.affected} 项`, ip);
    revalidatePath("/");
    revalidatePath("/project/[id]", "page");
    return NextResponse.json({ ok: true, affected: result.affected });
  }

  if (action === "set_price") {
    const price = String(body.price ?? "").trim().slice(0, 32) || null;
    const affected = bulkUpdatePrice(ids, price);
    logAdmin(
      session,
      "project.bulk_price",
      `${ids.length} 个项目`,
      `批量改价为 ${price ?? "免费/面议"}，影响 ${affected} 个项目`,
      ip
    );
    revalidatePath("/");
    return NextResponse.json({ ok: true, affected });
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
    const affected = bulkUpdateDeliveryLimits(ids, expireDays, maxDownloads);
    const expireLabel =
      expireDays === -1 ? "永久有效" : expireDays === 0 ? "跟随站点默认" : `${expireDays} 天`;
    const maxLabel =
      maxDownloads === -1 ? "不限次" : maxDownloads === 0 ? "跟随站点默认" : `${maxDownloads} 次`;
    logAdmin(
      session,
      "project.bulk_delivery_limits",
      `${ids.length} 个项目`,
      `批量改交付限制（有效期 ${expireLabel} / 限次 ${maxLabel}），影响 ${affected} 个项目`,
      ip
    );
    return NextResponse.json({ ok: true, affected });
  }

  if (action === "set_publish_at") {
    const publishAt = String(body.publishAt ?? "").trim().slice(0, 32) || null;
    if (publishAt) {
      const iso = publishAt.replace(" ", "T") + "Z";
      const date = new Date(iso);
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(publishAt) ||
          !Number.isFinite(date.getTime()) || date.toISOString() !== iso.replace("Z", ".000Z")) {
        return NextResponse.json({ error: "时间格式应为 YYYY-MM-DD HH:MM:SS" }, { status: 400 });
      }
    }
    const affected = bulkUpdatePublishAt(ids, publishAt);
    logAdmin(
      session,
      "project.bulk_publish_at",
      `${ids.length} 个项目`,
      `批量设置定时上架：${publishAt ?? "立即上架"}`,
      ip
    );
    revalidatePath("/");
    return NextResponse.json({ ok: true, affected });
  }

  if (action === "set_category") {
    const cat = String(body.category ?? "").trim();
    if (!cat) {
      return NextResponse.json({ error: "请选择目标分类" }, { status: 400 });
    }
    const affected = bulkUpdateCategory(ids, cat);
    logAdmin(
      session,
      "project.bulk_category",
      `${ids.length} 个项目`,
      `批量迁移分类至 ${cat}，影响 ${affected} 个项目`,
      ip
    );
    revalidatePath("/");
    return NextResponse.json({ ok: true, affected });
  }

  if (action === "bulk_restore") {
    const affected = bulkRestoreProjects(ids);
    logAdmin(
      session,
      "project.bulk_restore",
      `${ids.length} 个项目`,
      `批量从回收站恢复，影响 ${affected} 个项目`,
      ip
    );
    revalidatePath("/");
    revalidatePath("/sitemap.xml");
    return NextResponse.json({ ok: true, affected });
  }

  if (action === "bulk_purge") {
    const purged = purgeProjects(ids, { onlyTrashed: true });
    if (purged.length === 0) {
      return NextResponse.json({ ok: true, affected: 0 });
    }
    const previewNames = purged.slice(0, 5).map((r) => r.title).join("、");
    logAdmin(
      session,
      "project.bulk_purge",
      `${purged.length} 个项目`,
      `批量彻底删除项目及专属交付文件：${previewNames}${purged.length > 5 ? " 等" : ""}`,
      ip,
      "warn"
    );
    revalidatePath("/");
    revalidatePath("/sitemap.xml");
    return NextResponse.json({ ok: true, affected: purged.length });
  }

  return NextResponse.json({ error: "不支持的批量操作" }, { status: 400 });
}
