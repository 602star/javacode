import { NextRequest, NextResponse } from "next/server";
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
  const issueType = (req.nextUrl.searchParams.get("issueType") || "").trim();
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
  if (issueType) {
    baseWhere += " AND r.issue_type = ?";
    baseArgs.push(issueType);
  }
  if (projectId) {
    baseWhere += " AND r.project_id = ?";
    baseArgs.push(projectId);
  }
  if (q) {
    baseWhere +=
      " AND (r.description LIKE ? OR r.email LIKE ? OR r.admin_note LIKE ? OR p.title LIKE ?)";
    const like = `%${q}%`;
    baseArgs.push(like, like, like, like);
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
        `SELECT r.id, r.grant_id, r.project_id, p.title AS project_title, r.email,
                r.issue_type, r.description, r.status, r.admin_note, r.handled_by,
                r.handled_at, r.created_at
           FROM delivery_issue_reports r
           LEFT JOIN projects p ON p.id = r.project_id
          ${where}
          ORDER BY r.id DESC
          LIMIT 10000`
      )
      .all(...args) as Array<Record<string, unknown>>;
    const csv = buildCsv(
      ["工单ID", "项目", "买家邮箱", "凭证ID", "问题类型", "描述", "状态", "处理备注", "处理人", "提交时间", "处理时间"],
      rows.map((r) => [
        r.id,
        r.project_title ?? r.project_id ?? "",
        r.email ?? "",
        r.grant_id ?? "",
        r.issue_type ?? "",
        r.description ?? "",
        r.status === "open" ? "待处理" : r.status === "resolved" ? "已解决" : "已关闭",
        r.admin_note ?? "",
        r.handled_by ?? "",
        r.created_at ?? "",
        r.handled_at ?? "",
      ])
    );
    return csvResponse(csv, "售后工单.csv");
  }

  const total = (
    db
      .prepare(
        `SELECT COUNT(*) AS c
           FROM delivery_issue_reports r
           LEFT JOIN projects p ON p.id = r.project_id
          ${where}`
      )
      .get(...args) as { c: number }
  ).c;

  const summary = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN r.status = 'open' THEN 1 ELSE 0 END), 0) AS open,
              COALESCE(SUM(CASE WHEN r.status = 'resolved' THEN 1 ELSE 0 END), 0) AS resolved,
              COALESCE(SUM(CASE WHEN r.status = 'closed' THEN 1 ELSE 0 END), 0) AS closed
         FROM delivery_issue_reports r
         LEFT JOIN projects p ON p.id = r.project_id
        ${baseWhere}`
    )
    .get(...baseArgs) as {
    total: number;
    open: number;
    resolved: number;
    closed: number;
  };

  const issues = db
    .prepare(
      `SELECT r.id, r.grant_id, r.project_id, r.user_id, r.email, r.issue_type,
              r.description, r.status, r.admin_note, r.handled_by, r.handled_at, r.created_at,
              p.title AS project_title, u.nickname AS user_nickname
         FROM delivery_issue_reports r
         LEFT JOIN projects p ON p.id = r.project_id
         LEFT JOIN users u ON u.id = r.user_id
        ${where}
        ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'resolved' THEN 1 ELSE 2 END, r.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  const projects = db
    .prepare("SELECT id, title FROM projects ORDER BY updated_at DESC")
    .all();

  return NextResponse.json({
    issues,
    total,
    page,
    pageSize,
    summary,
    projects,
  });
}

/** 批量更新售后工单状态 */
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
  if (
    ids.length === 0 ||
    (status !== "open" && status !== "resolved" && status !== "closed")
  ) {
    return NextResponse.json({ error: "参数无效" }, { status: 400 });
  }

  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  const isHandled = status !== "open" ? 1 : 0;
  const r = db
    .prepare(
      `UPDATE delivery_issue_reports
          SET status = ?,
              handled_by = CASE WHEN ? = 1 THEN ? ELSE NULL END,
              handled_at = CASE WHEN ? = 1 THEN datetime('now','localtime') ELSE NULL END
        WHERE id IN (${placeholders})`
    )
    .run(status, isHandled, session.username, isHandled, ...ids);

  logAdmin(
    session,
    "issue.bulk_update",
    `${r.changes} 条`,
    `批量更新 ${r.changes} 条售后工单状态为 ${status}`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, updated: r.changes });
}
