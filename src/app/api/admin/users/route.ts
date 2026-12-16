import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { buildCsv, csvResponse } from "@/lib/csv";
import { appendDateRange } from "@/lib/date-filter";

const MAX_EXPORT_ROWS = 10000;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const status = (req.nextUrl.searchParams.get("status") ?? "").trim();
  const hasGrant = (req.nextUrl.searchParams.get("hasGrant") ?? "").trim();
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

  const users = db
    .prepare(
      `SELECT u.id, u.email, u.nickname, u.status, u.admin_note, u.created_at, u.last_login_at,
              (SELECT COUNT(*) FROM access_grants g WHERE g.user_id = u.id) AS grant_count,
              (SELECT COUNT(*) FROM access_grants g
                WHERE g.user_id = u.id AND g.revoked = 0) AS active_grant_count
         FROM users u
         ${where}
        ORDER BY u.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({ users, total, page, pageSize });
}
