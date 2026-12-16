import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { buildCsv, csvResponse } from "@/lib/csv";
import { appendDateRange } from "@/lib/date-filter";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;
const MAX_EXPORT_ROWS = 10000;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const result = req.nextUrl.searchParams.get("result") || "";
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  const isCsv = req.nextUrl.searchParams.get("export") === "csv";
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
  const args: Array<string | number> = [];
  if (result) {
    where += " AND l.result = ?";
    args.push(result);
  }
  if (projectId) {
    where += " AND l.project_id = ?";
    args.push(projectId);
  }
  if (q) {
    where += " AND (l.code LIKE ? OR l.email LIKE ? OR l.ip LIKE ? OR p.title LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  where = appendDateRange(where, args, "l.created_at", req.nextUrl.searchParams);

  const base = "FROM redeem_logs l LEFT JOIN projects p ON p.id = l.project_id";

  if (isCsv) {
    const rows = db
      .prepare(
        `SELECT l.code, p.title AS project_title, l.email, l.ip, l.result, l.created_at
         ${base} ${where}
         ORDER BY l.id DESC
         LIMIT ?`
      )
      .all(...args, MAX_EXPORT_ROWS) as Array<{
      code: string;
      project_title: string | null;
      email: string | null;
      ip: string | null;
      result: string;
      created_at: string;
    }>;

    const csv = buildCsv(
      ["兑换码", "项目", "邮箱", "IP", "结果", "时间"],
      rows.map((r) => [
        r.code,
        r.project_title ?? "",
        r.email ?? "",
        r.ip ?? "",
        r.result === "success" ? "成功" : "失败",
        r.created_at,
      ])
    );
    return csvResponse(csv, "兑换记录.csv");
  }

  const total = (
    db.prepare(`SELECT COUNT(*) AS c ${base} ${where}`).get(...args) as { c: number }
  ).c;

  const rows = db
    .prepare(
      `SELECT l.*, p.title AS project_title
       ${base} ${where}
       ORDER BY l.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  const projects = db
    .prepare("SELECT id, title FROM projects ORDER BY updated_at DESC")
    .all();

  return NextResponse.json({ logs: rows, total, page, pageSize, projects });
}
