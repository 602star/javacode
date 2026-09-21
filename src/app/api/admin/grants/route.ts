import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const status = req.nextUrl.searchParams.get("status") ?? "";
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(Number(req.nextUrl.searchParams.get("pageSize") ?? 20) || 20, 1),
    100
  );

  const db = getDb();
  let where = "WHERE 1=1";
  const args: Array<string | number> = [];

  if (q) {
    where += " AND (p.title LIKE ? OR u.email LIKE ? OR g.code LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }

  // 状态筛选（与前端展示口径保持一致）
  if (status === "revoked") {
    where += " AND g.revoked = 1";
  } else if (status === "expired") {
    where +=
      " AND g.revoked = 0 AND g.expires_at IS NOT NULL AND g.expires_at <= datetime('now','localtime')";
  } else if (status === "exhausted") {
    where +=
      " AND g.revoked = 0 AND g.max_downloads > 0 AND g.download_count >= g.max_downloads";
  } else if (status === "active") {
    where +=
      " AND g.revoked = 0 AND (g.expires_at IS NULL OR g.expires_at > datetime('now','localtime')) AND (g.max_downloads = 0 OR g.download_count < g.max_downloads)";
  }

  const base =
    "FROM access_grants g LEFT JOIN projects p ON p.id = g.project_id LEFT JOIN users u ON u.id = g.user_id";

  const total = (
    db.prepare(`SELECT COUNT(*) AS c ${base} ${where}`).get(...args) as {
      c: number;
    }
  ).c;

  const grants = db
    .prepare(
      `SELECT g.id, g.token, g.project_id, g.code, g.source, g.created_at,
              g.expires_at, g.max_downloads, g.download_count, g.revoked,
              g.last_download_at,
              p.title AS project_title,
              u.email AS user_email, u.id AS user_id,
              CASE
                WHEN g.revoked = 1 THEN 'revoked'
                WHEN g.expires_at IS NOT NULL AND g.expires_at <= datetime('now','localtime') THEN 'expired'
                WHEN g.max_downloads > 0 AND g.download_count >= g.max_downloads THEN 'exhausted'
                ELSE 'active'
              END AS status
       ${base} ${where}
       ORDER BY g.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({ grants, total, page, pageSize });
}
