import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";

function escapeCsv(v: unknown): string {
  const s = v == null ? "" : String(v);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const projectId = req.nextUrl.searchParams.get("projectId") || "";
  const status = req.nextUrl.searchParams.get("status") || "";

  let sql = `
    SELECT c.id, c.code, c.project_id, p.title AS project_title,
           c.status, c.created_at, c.redeemed_at, c.redeemed_ip
    FROM redeem_codes c
    LEFT JOIN projects p ON p.id = c.project_id
    WHERE 1=1`;
  const args: string[] = [];
  if (projectId) {
    sql += " AND c.project_id = ?";
    args.push(projectId);
  }
  if (status) {
    sql += " AND c.status = ?";
    args.push(status);
  }
  sql += " ORDER BY c.id DESC";

  const rows = db.prepare(sql).all(...args) as Record<string, unknown>[];

  const statusLabel: Record<string, string> = {
    unused: "未使用",
    used: "已使用",
    disabled: "已禁用",
  };

  const headers = [
    "ID",
    "兑换码",
    "项目ID",
    "项目名称",
    "状态",
    "创建时间",
    "兑换时间",
    "兑换IP",
  ];
  const lines: string[] = [headers.map(escapeCsv).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.code,
        r.project_id,
        r.project_title ?? "",
        statusLabel[String(r.status)] ?? r.status,
        r.created_at,
        r.redeemed_at ?? "",
        r.redeemed_ip ?? "",
      ]
        .map(escapeCsv)
        .join(",")
    );
  }

  // 加 BOM，Excel 打开中文不乱码
  const csv = "\uFEFF" + lines.join("\r\n");
  const filename = `兑换码_${new Date().toISOString().slice(0, 10)}.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(
        filename
      )}`,
    },
  });
}
