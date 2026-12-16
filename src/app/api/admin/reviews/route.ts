import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { appendDateRange } from "@/lib/date-filter";
import { buildCsv, csvResponse } from "@/lib/csv";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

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

  if (isCsv) {
    const rows = db
      .prepare(
        `SELECT r.id, r.project_id, p.title AS project_title, r.author_name, u.email AS user_email,
                r.rating, r.content, r.status, r.admin_reply, r.created_at
           FROM project_reviews r
           LEFT JOIN projects p ON p.id = r.project_id
           LEFT JOIN users u ON u.id = r.user_id
          ${where}
          ORDER BY r.id DESC
          LIMIT 10000`
      )
      .all(...args) as Array<Record<string, unknown>>;
    const csv = buildCsv(
      ["ID", "项目", "作者", "邮箱", "评分", "评价内容", "状态", "官方回复", "时间"],
      rows.map((r) => [
        r.id,
        r.project_title ?? r.project_id ?? "",
        r.author_name ?? "",
        r.user_email ?? "",
        r.rating ?? "",
        r.content ?? "",
        r.status === "published" ? "展示中" : "已隐藏",
        r.admin_reply ?? "",
        r.created_at ?? "",
      ])
    );
    return csvResponse(csv, "买家评价.csv");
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

/** 批量操作评价（隐藏 / 恢复展示 / 删除） */
export async function PATCH(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  let body: { ids?: unknown[]; action?: string };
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
  const action = body.action;
  if (
    ids.length === 0 ||
    (action !== "hide" && action !== "publish" && action !== "delete")
  ) {
    return NextResponse.json({ error: "参数无效" }, { status: 400 });
  }

  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  const affectedProjects = (
    db
      .prepare(
        `SELECT DISTINCT project_id FROM project_reviews WHERE id IN (${placeholders})`
      )
      .all(...ids) as Array<{ project_id: string }>
  ).map((r) => r.project_id);

  let updated = 0;
  if (action === "delete") {
    updated = db
      .prepare(`DELETE FROM project_reviews WHERE id IN (${placeholders})`)
      .run(...ids).changes;
  } else {
    const nextStatus = action === "hide" ? "hidden" : "published";
    updated = db
      .prepare(
        `UPDATE project_reviews SET status = ? WHERE id IN (${placeholders})`
      )
      .run(nextStatus, ...ids).changes;
  }

  for (const pid of affectedProjects) {
    revalidatePath(`/project/${pid}`);
  }

  logAdmin(
    session,
    `review.bulk_${action}`,
    `${updated} 条`,
    `批量${action === "hide" ? "隐藏" : action === "publish" ? "恢复展示" : "删除"} ${updated} 条买家评价`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, updated });
}
