import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { createGrant } from "@/lib/grants";
import { findUserByEmail, isValidEmail, normalizeEmail } from "@/lib/users";
import {
  getProjectForDeliveryAnyStatus,
  resolveExpireDays,
  resolveMaxDownloads,
} from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";
import { sendMail } from "@/lib/mailer";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { appendDateRange } from "@/lib/date-filter";
import { buildCsv, csvResponse } from "@/lib/csv";

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const status = req.nextUrl.searchParams.get("status") ?? "";
  const projectId = (req.nextUrl.searchParams.get("projectId") ?? "").trim();
  const source = (req.nextUrl.searchParams.get("source") ?? "").trim();
  const sort = (req.nextUrl.searchParams.get("sort") ?? "").trim();
  const isCsv = req.nextUrl.searchParams.get("export") === "csv";
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(Number(req.nextUrl.searchParams.get("pageSize") ?? 20) || 20, 1),
    100
  );

  const db = getDb();
  let where = "WHERE 1=1";
  const args: Array<string | number> = [];

  if (q) {
    where += " AND (p.title LIKE ? OR u.email LIKE ? OR g.email LIKE ? OR g.code LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (projectId) {
    where += " AND g.project_id = ?";
    args.push(projectId);
  }
  if (source === "redeem" || source === "manual") {
    where += " AND g.source = ?";
    args.push(source);
  }
  where = appendDateRange(where, args, "g.created_at", req.nextUrl.searchParams);

  // 状态筛选（多文件独立计次口径：存在至少一个文件/渠道达上限才计入「次数受限」）
  const hasExhaustedItemExpr = `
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
  `;

  if (status === "revoked") {
    where += " AND g.revoked = 1";
  } else if (status === "expired") {
    where +=
      " AND g.revoked = 0 AND g.expires_at IS NOT NULL AND g.expires_at <= datetime('now','localtime')";
  } else if (status === "exhausted") {
    where += ` AND g.revoked = 0 AND (${hasExhaustedItemExpr})`;
  } else if (status === "active") {
    where += ` AND g.revoked = 0 AND (g.expires_at IS NULL OR g.expires_at > datetime('now','localtime')) AND NOT (${hasExhaustedItemExpr})`;
  }

  const base =
    "FROM access_grants g LEFT JOIN projects p ON p.id = g.project_id LEFT JOIN users u ON u.id = g.user_id";

  if (isCsv) {
    const rows = db
      .prepare(
        `SELECT g.id, p.title AS project_title, g.project_id, COALESCE(u.email, g.email) AS user_email,
                g.code, g.source, g.download_count, g.max_downloads, g.expires_at, g.created_at,
                CASE
                  WHEN g.revoked = 1 THEN '已撤销'
                  WHEN g.expires_at IS NOT NULL AND g.expires_at <= datetime('now','localtime') THEN '已过期'
                  WHEN ${hasExhaustedItemExpr} THEN '次数用尽'
                  ELSE '有效'
                END AS status_label
         ${base} ${where}
         ORDER BY g.id DESC
         LIMIT 10000`
      )
      .all(...args) as Array<Record<string, unknown>>;

    const csv = buildCsv(
      ["ID", "项目", "归属邮箱", "来源码", "来源", "状态", "已下载", "上限", "过期时间", "创建时间"],
      rows.map((r) => [
        r.id,
        r.project_title ?? r.project_id ?? "",
        r.user_email ?? "访客",
        r.code ?? "",
        r.source === "manual" ? "后台手发" : "兑换码核销",
        r.status_label ?? "",
        r.download_count ?? 0,
        Number(r.max_downloads ?? 0) > 0 ? r.max_downloads : "不限",
        r.expires_at ?? "永久",
        r.created_at ?? "",
      ])
    );
    return csvResponse(csv, "交付凭证.csv");
  }

  const total = (
    db.prepare(`SELECT COUNT(*) AS c ${base} ${where}`).get(...args) as {
      c: number;
    }
  ).c;

  const orderBy =
    sort === "downloads_desc"
      ? "g.download_count DESC, g.id DESC"
      : sort === "expires_asc"
        ? "CASE WHEN g.expires_at IS NULL THEN 1 ELSE 0 END, g.expires_at ASC, g.id DESC"
        : "g.id DESC";

  const grants = db
    .prepare(
      `SELECT g.id, g.token, g.project_id, g.code, g.source, g.created_at,
              g.expires_at, g.max_downloads, g.download_count, g.revoked,
              g.last_download_at, g.email AS guest_email,
              p.title AS project_title,
              COALESCE(u.email, g.email) AS user_email, u.id AS user_id,
              CASE
                WHEN g.revoked = 1 THEN 'revoked'
                WHEN g.expires_at IS NOT NULL AND g.expires_at <= datetime('now','localtime') THEN 'expired'
                WHEN ${hasExhaustedItemExpr} THEN 'exhausted'
                ELSE 'active'
              END AS status
       ${base} ${where}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({ grants, total, page, pageSize });
}

/** 批量操作交付凭证（撤销 / 恢复 / 延期 / 重置次数） */
export async function PATCH(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  let body: { ids?: unknown[]; action?: string; days?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ids = Array.isArray(body.ids)
    ? Array.from(
        new Set(
          body.ids
            .map((x) => Math.floor(Number(x)))
            .filter((n) => Number.isFinite(n) && n > 0)
        )
      ).slice(0, 200)
    : [];

  if (ids.length === 0) {
    return NextResponse.json({ error: "请先勾选要操作的凭证" }, { status: 400 });
  }

  const action = body.action;
  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");

  if (action === "revoke" || action === "restore") {
    const val = action === "revoke" ? 1 : 0;
    const r = db
      .prepare(`UPDATE access_grants SET revoked = ? WHERE id IN (${placeholders})`)
      .run(val, ...ids);
    logAdmin(
      session,
      action === "revoke" ? "grant.bulk_revoke" : "grant.bulk_restore",
      `${r.changes} 条`,
      `批量${action === "revoke" ? "撤销" : "恢复"} ${r.changes} 条交付凭证`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, updated: r.changes });
  }

  if (action === "reset_count") {
    const updated = db.transaction(() => {
      db.prepare(
        `DELETE FROM grant_item_downloads WHERE grant_id IN (${placeholders})`
      ).run(...ids);
      return db
        .prepare(
          `UPDATE access_grants SET download_count = 0 WHERE id IN (${placeholders})`
        )
        .run(...ids).changes;
    })();
    logAdmin(
      session,
      "grant.bulk_reset_count",
      `${updated} 条`,
      `批量重置 ${updated} 条交付凭证的下载次数`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, updated });
  }

  if (action === "extend") {
    const days = Math.min(Math.max(Math.floor(Number(body.days) || 30), 1), 3650);
    const r = db
      .prepare(
        `UPDATE access_grants
            SET expires_at = datetime(
              CASE
                WHEN expires_at IS NOT NULL AND expires_at > datetime('now','localtime')
                THEN expires_at
                ELSE datetime('now','localtime')
              END,
              '+' || ? || ' days'
            )
          WHERE id IN (${placeholders})`
      )
      .run(days, ...ids);
    logAdmin(
      session,
      "grant.bulk_extend",
      `${r.changes} 条`,
      `批量延长 ${r.changes} 条交付凭证有效期 ${days} 天`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, updated: r.changes });
  }

  return NextResponse.json({ error: "不支持的批量操作" }, { status: 400 });
}

/** 后台手动发放交付凭证（用于微信直购、售后补发、内测赠送） */
export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  let body: {
    projectId?: string;
    userEmail?: string;
    expireDays?: number | null;
    maxDownloads?: number | null;
    sendEmail?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const projectId = String(body.projectId ?? "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "请选择项目" }, { status: 400 });
  }

  const db = getDb();
  const projectRow = db
    .prepare(
      "SELECT id, title, price, delivery_expire_days, delivery_max_downloads FROM projects WHERE id = ? AND deleted_at IS NULL"
    )
    .get(projectId) as
    | {
        id: string;
        title: string;
        price: string | null;
        delivery_expire_days: number | null;
        delivery_max_downloads: number | null;
      }
    | undefined;
  if (!projectRow) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  const emailRaw = normalizeEmail(body.userEmail ?? "");
  if (emailRaw && !isValidEmail(emailRaw)) {
    return NextResponse.json({ error: "邮箱格式不正确" }, { status: 400 });
  }
  const user = emailRaw ? findUserByEmail(emailRaw) : undefined;

  const settings = getSettings();
  const expireDays =
    body.expireDays !== undefined && body.expireDays !== null
      ? Math.max(0, Math.floor(Number(body.expireDays) || 0))
      : resolveExpireDays(
          projectRow.delivery_expire_days ?? 0,
          Number(settings.download_expire_days)
        );
  const maxDownloads =
    body.maxDownloads !== undefined && body.maxDownloads !== null
      ? Math.max(0, Math.floor(Number(body.maxDownloads) || 0))
      : resolveMaxDownloads(
          projectRow.delivery_max_downloads ?? 0,
          Number(settings.download_max_downloads)
        );

  const parsedPrice = projectRow.price
    ? Number(String(projectRow.price).match(/(\d+(?:\.\d+)?)/)?.[1] ?? 0)
    : null;

  const grant = createGrant({
    projectId: projectRow.id,
    userId: user?.id ?? null,
    email: emailRaw || user?.email || null,
    priceSnapshot: parsedPrice && Number.isFinite(parsedPrice) ? parsedPrice : null,
    code: null,
    expireDays,
    maxDownloads,
    source: "manual",
  });
  if (!grant) {
    return NextResponse.json({ error: "创建凭证失败" }, { status: 500 });
  }

  const base = getSiteUrl(req.nextUrl.origin);
  const downloadUrl = `/api/download/${grant.token}`;
  const downloadUrlAbsolute = `${base}${downloadUrl}`;

  let mailStatus: "sent" | "failed" | "skipped" | "none" = "none";
  if (body.sendEmail && emailRaw) {
    // 后台手动发放（如内测赠送 / 售后补发）可能针对草稿或已下架项目，不限制 published
    const fullProj = getProjectForDeliveryAnyStatus(projectRow.id);
    const lines = [`管理员已为你发放「${projectRow.title}」的交付下载凭证。`, ""];
    const files = fullProj?.deliveryFiles ?? [];
    const links = fullProj?.deliveryLinks ?? [];
    if (files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        lines.push(
          `站内下载（${files[i].label}）：${base}/api/download/${grant.token}?channel=file&index=${i}`
        );
      }
    }
    if (links.length > 0) {
      for (let i = 0; i < links.length; i++) {
        const l = links[i];
        const parts = [
          `${l.label}：${base}/api/download/${grant.token}?channel=link&index=${i}`,
        ];
        if (l.code) parts.push(`提取码：${l.code}`);
        if (l.note) parts.push(`说明：${l.note}`);
        lines.push(parts.join("  "));
      }
    }
    if (files.length === 0 && links.length === 0) {
      lines.push(`下载地址：${downloadUrlAbsolute}`);
      if (fullProj?.deliveryCode) lines.push(`提取码：${fullProj.deliveryCode}`);
    }
    if (fullProj?.deliveryNote) lines.push(`通用说明：${fullProj.deliveryNote}`);
    if (grant.expires_at) lines.push(`链接有效期至：${grant.expires_at}`);
    if (grant.max_downloads > 0)
      lines.push(`下载次数上限：每个文件/渠道 ${grant.max_downloads} 次`);
    if (user) {
      lines.push("", `你也可以登录账号在「我的兑换」中查看：${base}/account`);
    }
    mailStatus = await sendMail({
      to: emailRaw,
      subject: `【${settings.site_name}】交付凭证发放：${projectRow.title}`,
      text: lines.join("\n"),
    });
  }

  logAdmin(
    session,
    "grant.create",
    String(grant.id),
    `手动发放「${projectRow.title}」凭证${emailRaw ? `（${emailRaw}）` : ""}`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    grant,
    downloadUrl,
    downloadUrlAbsolute,
    boundUser: user ? { id: user.id, email: user.email } : null,
    mailStatus,
  });
}
