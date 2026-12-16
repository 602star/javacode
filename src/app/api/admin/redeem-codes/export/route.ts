import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { buildCsv, csvResponse } from "@/lib/csv";
import { getSiteUrl } from "@/lib/site-url";
import { appendDateRange } from "@/lib/date-filter";

const STATUS_LABEL: Record<string, string> = {
  unused: "未使用",
  used: "已使用",
  disabled: "已禁用",
};

const TYPE_LABEL: Record<string, string> = {
  single: "单项目",
  bundle: "套餐合集",
  any: "全站通兑",
};

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const projectId = req.nextUrl.searchParams.get("projectId") || "";
  const status = req.nextUrl.searchParams.get("status") || "";
  const issued = req.nextUrl.searchParams.get("issued") || "";
  const codeType = (req.nextUrl.searchParams.get("codeType") || "").trim();
  const q = (req.nextUrl.searchParams.get("q") || "").trim();

  let sql = `
    SELECT c.id, c.code, c.code_type, c.project_id, p.title AS project_title,
           c.status, c.note, c.expires_at, c.issued_order_no,
           c.created_at, c.redeemed_at, c.redeemed_ip
    FROM redeem_codes c
    LEFT JOIN projects p ON p.id = c.project_id
    WHERE 1=1`;
  const args: Array<string | number> = [];
  if (projectId) {
    sql +=
      " AND (c.project_id = ? OR (c.code_type = 'bundle' AND c.bundle_project_ids LIKE ?))";
    args.push(projectId, `%"${projectId}"%`);
  }
  if (status) {
    sql += " AND c.status = ?";
    args.push(status);
  }
  if (issued === "unissued") {
    sql += " AND c.issued_order_no IS NULL";
  } else if (issued === "issued") {
    sql += " AND c.issued_order_no IS NOT NULL";
  }
  if (codeType === "single" || codeType === "bundle" || codeType === "any") {
    sql += " AND COALESCE(c.code_type, 'single') = ?";
    args.push(codeType);
  }
  if (q) {
    sql +=
      " AND (c.code LIKE ? OR p.title LIKE ? OR c.note LIKE ? OR c.issued_order_no LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql = appendDateRange(sql, args, "c.created_at", req.nextUrl.searchParams);
  sql += " ORDER BY c.id DESC";

  const rows = db.prepare(sql).all(...args) as Record<string, unknown>[];
  const base = getSiteUrl(req.nextUrl.origin);

  const csv = buildCsv(
    [
      "ID",
      "兑换码",
      "一键兑换链接",
      "类型",
      "项目ID",
      "项目名称",
      "状态",
      "备注",
      "截止时间",
      "发卡订单号",
      "创建时间",
      "兑换时间",
      "兑换IP",
    ],
    rows.map((r) => {
      const code = String(r.code ?? "");
      const codeType = String(r.code_type ?? "single");
      return [
        r.id,
        code,
        code ? `${base}/redeem?code=${encodeURIComponent(code)}` : "",
        TYPE_LABEL[codeType] ?? codeType,
        r.project_id,
        r.project_id === "*" ? "全站任选" : (r.project_title ?? ""),
        STATUS_LABEL[String(r.status)] ?? r.status,
        r.note ?? "",
        r.expires_at ?? "",
        r.issued_order_no ?? "",
        r.created_at,
        r.redeemed_at ?? "",
        r.redeemed_ip ?? "",
      ];
    })
  );

  const filename = `兑换码_${new Date().toISOString().slice(0, 10)}.csv`;
  return csvResponse(csv, filename);
}
