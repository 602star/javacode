import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { buildCsv, csvResponse } from "@/lib/csv";
import { appendDateRange } from "@/lib/date-filter";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

const MAX_EXPORT_ROWS = 10000;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const status = (req.nextUrl.searchParams.get("status") ?? "").trim();
  const hasGrant = (req.nextUrl.searchParams.get("hasGrant") ?? "").trim();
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
    where += " AND (u.email LIKE ? OR u.nickname LIKE ? OR u.admin_note LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (status === "active" || status === "banned") {
    where += " AND u.status = ?";
    args.push(status);
  }
  if (hasGrant === "yes") {
    where += " AND EXISTS (SELECT 1 FROM access_grants g WHERE g.user_id = u.id)";
  } else if (hasGrant === "no") {
    where += " AND NOT EXISTS (SELECT 1 FROM access_grants g WHERE g.user_id = u.id)";
  }
  where = appendDateRange(where, args, "u.created_at", req.nextUrl.searchParams);

  if (isCsv) {
    const rows = db
      .prepare(
        `SELECT u.id, u.email, u.nickname, u.status, u.admin_note, u.created_at, u.last_login_at,
                (SELECT COUNT(*) FROM access_grants g WHERE g.user_id = u.id) AS grant_count
           FROM users u
           ${where}
          ORDER BY u.id DESC
          LIMIT ?`
      )
      .all(...args, MAX_EXPORT_ROWS) as Array<{
      id: number;
      email: string;
      nickname: string | null;
      status: string;
      admin_note: string | null;
      created_at: string;
      last_login_at: string | null;
      grant_count: number;
    }>;

    const csv = buildCsv(
      ["ID", "邮箱", "昵称", "状态", "凭证数", "客服备注", "注册时间", "最近登录"],
      rows.map((r) => [
        r.id,
        r.email,
        r.nickname ?? "",
        r.status === "active" ? "正常" : "已禁用",
        r.grant_count,
        r.admin_note ?? "",
        r.created_at,
        r.last_login_at ?? "",
      ])
    );
    return csvResponse(csv, "用户列表.csv");
  }

  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM users u ${where}`).get(...args) as {
      c: number;
    }
  ).c;

  const orderBy =
    sort === "last_login"
      ? "CASE WHEN u.last_login_at IS NULL THEN 1 ELSE 0 END, u.last_login_at DESC, u.id DESC"
      : sort === "grants_desc"
        ? "grant_count DESC, u.id DESC"
        : "u.id DESC";

  const users = db
    .prepare(
      `SELECT u.id, u.email, u.nickname, u.status, u.admin_note, u.created_at, u.last_login_at,
              (SELECT COUNT(*) FROM access_grants g WHERE g.user_id = u.id) AS grant_count,
              (SELECT COUNT(*) FROM access_grants g
                WHERE g.user_id = u.id AND g.revoked = 0) AS active_grant_count
         FROM users u
         ${where}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({ users, total, page, pageSize });
}

/** 批量启用 / 禁用用户（禁用同步冻结其有效凭证） */
export async function PATCH(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  let body: { ids?: unknown[]; status?: string };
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
  const status = body.status;
  if (ids.length === 0 || (status !== "active" && status !== "banned")) {
    return NextResponse.json({ error: "参数无效" }, { status: 400 });
  }

  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  const updated = db.transaction(() => {
    const r = db
      .prepare(`UPDATE users SET status = ? WHERE id IN (${placeholders})`)
      .run(status, ...ids);
    if (status === "banned") {
      db.prepare(
        `UPDATE access_grants SET revoked = 1 WHERE user_id IN (${placeholders}) AND revoked = 0`
      ).run(...ids);
    }
    return r.changes;
  })();

  logAdmin(
    session,
    status === "banned" ? "user.bulk_disable" : "user.bulk_enable",
    `${updated} 人`,
    `批量${status === "banned" ? "禁用" : "启用"} ${updated} 个用户`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, updated });
}
