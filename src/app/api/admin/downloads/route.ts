import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { buildCsv, csvResponse } from "@/lib/csv";
import { appendDateRange } from "@/lib/date-filter";

const MAX_EXPORT_ROWS = 10000;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const result = req.nextUrl.searchParams.get("result") ?? "";
  const projectId = (req.nextUrl.searchParams.get("projectId") ?? "").trim();
  const channel = (req.nextUrl.searchParams.get("channel") ?? "").trim();
  const isCsv = req.nextUrl.searchParams.get("export") === "csv";
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(Number(req.nextUrl.searchParams.get("pageSize") ?? 20) || 20, 1),
    100
  );

  const db = getDb();
  let where = "WHERE 1=1";
  const args: Array<string | number> = [];
  if (q) {
    where +=
      " AND (p.title LIKE ? OR u.email LIKE ? OR d.ip LIKE ? OR d.item_label LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (result) {
    where += " AND d.result = ?";
    args.push(result);
  }
  if (projectId) {
    where += " AND d.project_id = ?";
    args.push(projectId);
  }
  if (channel === "file" || channel === "link") {
    where += " AND d.channel = ?";
    args.push(channel);
  }
  where = appendDateRange(where, args, "d.created_at", req.nextUrl.searchParams);

  const base =
    "FROM download_logs d LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN users u ON u.id = d.user_id";

  if (isCsv) {
    const rows = db
      .prepare(
        `SELECT p.title AS project_title, d.project_id, d.channel, d.item_label, u.email AS user_email, d.ip, d.result, d.user_agent, d.created_at
         ${base} ${where}
         ORDER BY d.id DESC
         LIMIT ?`
      )
      .all(...args, MAX_EXPORT_ROWS) as Array<{
      project_title: string | null;
      project_id: string | null;
      channel: string | null;
      item_label: string | null;
      user_email: string | null;
      ip: string | null;
      result: string;
      user_agent: string | null;
      created_at: string;
    }>;

    const csv = buildCsv(
      ["项目", "渠道", "下载项", "用户邮箱", "IP", "结果", "User-Agent", "时间"],
      rows.map((r) => [
        r.project_title ?? r.project_id ?? "",
        r.channel === "file" ? "站内文件" : r.channel === "link" ? "外链网盘" : "",
        r.item_label ?? "",
        r.user_email ?? "访客",
        r.ip ?? "",
        r.result === "success" ? "成功" : r.result === "denied" ? "被拒绝" : r.result,
        r.user_agent ?? "",
        r.created_at,
      ])
    );
    return csvResponse(csv, "下载记录.csv");
  }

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

  const projects = db
    .prepare("SELECT id, title FROM projects ORDER BY updated_at DESC")
    .all();

  return NextResponse.json({ logs, total, page, pageSize, projects });
}
