import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";

function parseDateParam(raw: string | null, fallback: string): string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return fallback;
  return raw;
}

/** 财务对账与收入明细统计接口 */
export async function GET(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 29 * 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  const from = parseDateParam(req.nextUrl.searchParams.get("from"), thirtyDaysAgo);
  const to = parseDateParam(req.nextUrl.searchParams.get("to"), today);
  const source = (req.nextUrl.searchParams.get("source") || "").trim();
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(Number(req.nextUrl.searchParams.get("pageSize") ?? 25) || 25, 1),
    100
  );

  const fromTs = `${from} 00:00:00`;
  const toTs = `${to} 23:59:59`;

  let where = "WHERE g.revoked = 0 AND g.created_at >= ? AND g.created_at <= ?";
  const args: Array<string | number> = [fromTs, toTs];
  if (source === "api") {
    where += " AND rc.issued_order_no IS NOT NULL";
  } else if (source === "redeem") {
    where += " AND g.source = 'redeem' AND rc.issued_order_no IS NULL";
  } else if (source === "manual") {
    where += " AND g.source = 'manual'";
  }

  const baseFrom = `
    FROM access_grants g
    LEFT JOIN projects p ON p.id = g.project_id
    LEFT JOIN users u ON u.id = g.user_id
    LEFT JOIN redeem_codes rc ON rc.code = g.code
  `;

  // 金额口径：优先使用成交价快照 price_snapshot，回退到项目标价数字
  const amountExpr = `COALESCE(g.price_snapshot, CAST(REPLACE(REPLACE(COALESCE(p.price, '0'), '¥', ''), '￥', '') AS REAL), 0)`;

  const summary = db
    .prepare(
      `SELECT COUNT(*) AS order_count,
              ROUND(COALESCE(SUM(${amountExpr}), 0), 2) AS total_revenue,
              SUM(CASE WHEN rc.issued_order_no IS NOT NULL THEN 1 ELSE 0 END) AS api_orders,
              ROUND(COALESCE(SUM(CASE WHEN rc.issued_order_no IS NOT NULL THEN ${amountExpr} ELSE 0 END), 0), 2) AS api_revenue,
              SUM(CASE WHEN g.source = 'manual' THEN 1 ELSE 0 END) AS manual_orders
         ${baseFrom}
        ${where}`
    )
    .get(...args) as {
    order_count: number;
    total_revenue: number;
    api_orders: number;
    api_revenue: number;
    manual_orders: number;
  };

  const dailyTrend = db
    .prepare(
      `SELECT substr(g.created_at, 1, 10) AS day,
              COUNT(*) AS orders,
              ROUND(COALESCE(SUM(${amountExpr}), 0), 2) AS revenue
         ${baseFrom}
        ${where}
        GROUP BY day
        ORDER BY day ASC`
    )
    .all(...args);

  const byProject = db
    .prepare(
      `SELECT g.project_id,
              COALESCE(p.title, g.project_id) AS project_title,
              COUNT(*) AS orders,
              ROUND(COALESCE(SUM(${amountExpr}), 0), 2) AS revenue
         ${baseFrom}
        ${where}
        GROUP BY g.project_id
        ORDER BY revenue DESC, orders DESC
        LIMIT 20`
    )
    .all(...args);

  const total = summary.order_count || 0;
  const rows = db
    .prepare(
      `SELECT g.id AS grant_id,
              g.created_at,
              g.project_id,
              COALESCE(p.title, g.project_id) AS project_title,
              g.code,
              rc.issued_order_no,
              g.source,
              COALESCE(u.email, g.email, '未登录访客') AS buyer,
              ROUND(${amountExpr}, 2) AS amount
         ${baseFrom}
        ${where}
        ORDER BY g.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({
    from,
    to,
    summary,
    dailyTrend,
    byProject,
    rows,
    total,
    page,
    pageSize,
  });
}
