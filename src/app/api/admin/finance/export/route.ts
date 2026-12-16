import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import { buildCsv, csvResponse } from "@/lib/csv";

function parseDateParam(raw: string | null, fallback: string): string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return fallback;
  return raw;
}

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

  let where = "WHERE g.revoked = 0 AND g.created_at >= ? AND g.created_at <= ?";
  const args: string[] = [`${from} 00:00:00`, `${to} 23:59:59`];
  if (source === "api") {
    where += " AND rc.issued_order_no IS NOT NULL";
  } else if (source === "redeem") {
    where += " AND g.source = 'redeem' AND rc.issued_order_no IS NULL";
  } else if (source === "manual") {
    where += " AND g.source = 'manual'";
  }

  const amountExpr = `COALESCE(g.price_snapshot, CAST(REPLACE(REPLACE(COALESCE(p.price, '0'), '¥', ''), '￥', '') AS REAL), 0)`;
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
         FROM access_grants g
         LEFT JOIN projects p ON p.id = g.project_id
         LEFT JOIN users u ON u.id = g.user_id
         LEFT JOIN redeem_codes rc ON rc.code = g.code
        ${where}
        ORDER BY g.id DESC`
    )
    .all(...args) as Array<Record<string, unknown>>;

  const csv = buildCsv(
    [
      "凭证ID",
      "成交时间",
      "项目ID",
      "项目名称",
      "兑换码",
      "发卡外部订单号",
      "渠道来源",
      "买家",
      "成交价快照(元)",
    ],
    rows.map((r) => [
      r.grant_id,
      r.created_at,
      r.project_id,
      r.project_title,
      r.code ?? "",
      r.issued_order_no ?? "",
      r.issued_order_no
        ? "发卡API"
        : r.source === "manual"
          ? "后台手动发放"
          : "站内兑换码",
      r.buyer,
      r.amount,
    ])
  );

  return csvResponse(csv, `财务对账_${from}_${to}.csv`);
}
