import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const result = req.nextUrl.searchParams.get("result") ?? "";
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(Number(req.nextUrl.searchParams.get("pageSize") ?? 20) || 20, 1),
    100
  );

  const db = getDb();
  let where = "WHERE 1=1";
  const args: string[] = [];
  if (q) {
    where += " AND (p.title LIKE ? OR u.email LIKE ? OR d.ip LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (result) {
    where += " AND d.result = ?";
    args.push(result);
  }

  const base =
    "FROM download_logs d LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN users u ON u.id = d.user_id";

  const total = (
    db.prepare(`SELECT COUNT(*) AS c ${base} ${where}`).get(...args) as {
      c: number;
    }
  ).c;

  const logs = db
    .prepare(
      `SELECT d.*, p.title AS project_title, u.email AS user_email
       ${base} ${where}
       ORDER BY d.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({ logs, total, page, pageSize });
}
