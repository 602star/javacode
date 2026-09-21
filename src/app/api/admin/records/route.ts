import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const result = req.nextUrl.searchParams.get("result") || "";
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(
      Number(req.nextUrl.searchParams.get("pageSize") ?? DEFAULT_PAGE_SIZE) ||
        DEFAULT_PAGE_SIZE,
      1
    ),
    MAX_PAGE_SIZE
  );

  const db = getDb();

  let where = "WHERE 1=1";
  const args: string[] = [];
  if (result) {
    where += " AND l.result = ?";
    args.push(result);
  }

  const total = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM redeem_logs l ${where}`)
      .get(...args) as { c: number }
  ).c;

  const rows = db
    .prepare(
      `SELECT l.*, p.title AS project_title
       FROM redeem_logs l
       LEFT JOIN projects p ON p.id = l.project_id
       ${where}
       ORDER BY l.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({ logs: rows, total, page, pageSize });
}
