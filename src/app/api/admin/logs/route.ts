import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireSuper } from "@/lib/auth";

/** action 前缀 → 分类，供前台筛选 */
const CATEGORIES: Array<[string, string]> = [
  ["login", "admin.login"],
  ["login", "admin.login_failed"],
  ["login", "admin.logout"],
  ["admin", "admin.create"],
  ["admin", "admin.delete"],
  ["admin", "admin.password_change"],
  ["admin", "admin.reset_password"],
  ["admin", "admin.role_change"],
  ["admin", "admin.enable"],
  ["admin", "admin.disable"],
  ["project", "project."],
  ["user", "user."],
  ["code", "code."],
  ["grant", "grant."],
  ["settings", "settings."],
  ["category", "category."],
  ["tag", "tag."],
  ["upload", "upload."],
  ["issue", "issue."],
  ["review", "review."],
  ["email", "email."],
  ["email", "email_template."],
];

export type LogQuery = {
  where: string;
  args: (string | number)[];
};

/** 构建 WHERE 子句，列表与导出共用，避免两处条件漂移 */
export function buildLogQuery(sp: URLSearchParams): LogQuery {
  let where = "WHERE 1=1";
  const args: (string | number)[] = [];

  const q = (sp.get("q") ?? "").trim();
  if (q) {
    where += " AND (username LIKE ? OR action LIKE ? OR target LIKE ? OR detail LIKE ? OR ip LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }

  const action = (sp.get("action") ?? "").trim();
  if (action) {
    where += " AND action = ?";
    args.push(action);
  }

  const category = (sp.get("category") ?? "").trim();
  if (category) {
    const prefixes = CATEGORIES.filter(([c]) => c === category).map(([, p]) => p);
    if (prefixes.length) {
      const clauses = prefixes.map((p) =>
        p.endsWith(".") ? "action LIKE ?" : "action = ?"
      );
      where += ` AND (${clauses.join(" OR ")})`;
      for (const p of prefixes) args.push(p.endsWith(".") ? `${p}%` : p);
    }
  }

  const level = (sp.get("level") ?? "").trim();
  if (level === "info" || level === "warn" || level === "danger") {
    where += " AND level = ?";
    args.push(level);
  }

  const username = (sp.get("username") ?? "").trim();
  if (username) {
    where += " AND username = ?";
    args.push(username);
  }

  // 时间范围：前端传 YYYY-MM-DD
  const from = (sp.get("from") ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    where += " AND created_at >= ?";
    args.push(`${from} 00:00:00`);
  }
  const to = (sp.get("to") ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    where += " AND created_at <= ?";
    args.push(`${to} 23:59:59`);
  }

  return { where, args };
}

export const LOG_COLUMNS =
  "id, admin_id, username, action, target, detail, ip, level, created_at";

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const sp = req.nextUrl.searchParams;
  const page = Math.max(Number(sp.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(Number(sp.get("pageSize") ?? 30) || 30, 1),
    200
  );

  const db = getDb();
  const { where, args } = buildLogQuery(sp);

  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM admin_logs ${where}`).get(...args) as {
      c: number;
    }
  ).c;

  const logs = db
    .prepare(
      `SELECT ${LOG_COLUMNS} FROM admin_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  // 操作人下拉：取历史出现过的用户名
  const actors = (
    db
      .prepare(
        "SELECT DISTINCT username FROM admin_logs WHERE username IS NOT NULL ORDER BY username"
      )
      .all() as { username: string }[]
  ).map((r) => r.username);

  return NextResponse.json({ logs, total, page, pageSize, actors });
}