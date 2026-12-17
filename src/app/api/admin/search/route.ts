import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";

/**
 * 后台全局售后速查（Cmd/Ctrl + K）
 * 一次性跨表检索：项目、用户、兑换码、交付凭证。
 */
export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (!q) {
    return NextResponse.json({
      projects: [],
      users: [],
      codes: [],
      grants: [],
    });
  }

  const db = getDb();
  const like = `%${q}%`;
  const isSupport = session.role === "support";

  const projects = isSupport
    ? []
    : db
        .prepare(
          `SELECT id, title, price, status
             FROM projects
            WHERE deleted_at IS NULL AND (title LIKE ? OR id LIKE ? OR tags LIKE ?)
            ORDER BY updated_at DESC
            LIMIT 6`
        )
        .all(like, like, like);

  const users = db
    .prepare(
      `SELECT id, email, nickname, status
         FROM users
        WHERE email LIKE ? OR nickname LIKE ?
        ORDER BY id DESC
        LIMIT 6`
    )
    .all(like, like);

  const codes = isSupport
    ? []
    : db
        .prepare(
          `SELECT c.id, c.code, c.status, c.note, c.project_id, p.title AS project_title
             FROM redeem_codes c
             LEFT JOIN projects p ON p.id = c.project_id
            WHERE c.code LIKE ? OR c.note LIKE ? OR c.issued_order_no LIKE ?
            ORDER BY c.id DESC
            LIMIT 6`
        )
        .all(like, like, like);

  const grants = db
    .prepare(
      `SELECT g.id, g.project_id, g.code, g.revoked, g.expires_at,
              p.title AS project_title, COALESCE(u.email, g.email) AS email
         FROM access_grants g
         LEFT JOIN projects p ON p.id = g.project_id
         LEFT JOIN users u ON u.id = g.user_id
        WHERE g.code LIKE ? OR u.email LIKE ? OR g.email LIKE ? OR p.title LIKE ?
        ORDER BY g.id DESC
        LIMIT 6`
    )
    .all(like, like, like, like);

  return NextResponse.json({ projects, users, codes, grants });
}
