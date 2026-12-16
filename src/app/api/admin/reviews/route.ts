import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { appendDateRange } from "@/lib/date-filter";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const status = (req.nextUrl.searchParams.get("status") || "").trim();
  const rating = (req.nextUrl.searchParams.get("rating") || "").trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(
      Number(req.nextUrl.searchParams.get("pageSize") ?? DEFAULT_PAGE_SIZE) ||
        DEFAULT_PAGE_SIZE,
      1
    ),
    MAX_PAGE_SIZE
  );

  let baseWhere = "WHERE 1=1";
  const baseArgs: Array<string | number> = [];
  if (rating && /^[1-5]$/.test(rating)) {
    baseWhere += " AND r.rating = ?";
    baseArgs.push(Number(rating));
  }
  if (projectId) {
    baseWhere += " AND r.project_id = ?";
    baseArgs.push(projectId);
  }
  if (q) {
    baseWhere +=
      " AND (r.content LIKE ? OR r.author_name LIKE ? OR r.admin_reply LIKE ? OR u.email LIKE ? OR p.title LIKE ?)";
    const like = `%${q}%`;
    baseArgs.push(like, like, like, like, like);
  }
  baseWhere = appendDateRange(baseWhere, baseArgs, "r.created_at", req.nextUrl.searchParams);

  let where = baseWhere;
  const args = [...baseArgs];
  if (status) {
    where += " AND r.status = ?";
    args.push(status);
  }

  const total = (
    db
      .prepare(
        `SELECT COUNT(*) AS c
           FROM project_reviews r
           LEFT JOIN projects p ON p.id = r.project_id
           LEFT JOIN users u ON u.id = r.user_id
          ${where}`
      )
      .get(...args) as { c: number }
  ).c;

  const summary = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN r.status = 'published' THEN 1 ELSE 0 END), 0) AS published,
              COALESCE(SUM(CASE WHEN r.status = 'hidden' THEN 1 ELSE 0 END), 0) AS hidden,
              COALESCE(SUM(CASE WHEN r.admin_reply IS NOT NULL AND TRIM(r.admin_reply) != '' THEN 1 ELSE 0 END), 0) AS replied,
              ROUND(AVG(r.rating), 1) AS avg_rating
         FROM project_reviews r
         LEFT JOIN projects p ON p.id = r.project_id
         LEFT JOIN users u ON u.id = r.user_id
        ${baseWhere}`
    )
    .get(...baseArgs) as {
    total: number;
    published: number;
    hidden: number;
    replied: number;
    avg_rating: number | null;
  };

  const reviews = db
    .prepare(
      `SELECT r.id, r.project_id, r.user_id, r.grant_id, r.rating, r.content,
              r.author_name, r.status, r.admin_reply, r.admin_reply_at, r.created_at,
              p.title AS project_title, u.email AS user_email
         FROM project_reviews r
         LEFT JOIN projects p ON p.id = r.project_id
         LEFT JOIN users u ON u.id = r.user_id
        ${where}
        ORDER BY r.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  const projects = db
    .prepare("SELECT id, title FROM projects ORDER BY updated_at DESC")
    .all();

  return NextResponse.json({
    reviews,
    total,
    page,
    pageSize,
    summary,
    projects,
  });
}
