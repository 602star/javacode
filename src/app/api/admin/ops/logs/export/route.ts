import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getObsDb } from "@/lib/obs-db";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { safeCsvCell } from "@/lib/observability/redact";

export const dynamic = "force-dynamic";

const MAX_EXPORT = 10000;

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const sp = req.nextUrl.searchParams;
  const type = (sp.get("type") ?? "operations").trim();
  const q = (sp.get("q") ?? "").trim().slice(0, 120);
  const level = (sp.get("level") ?? "").trim();
  const result = (sp.get("result") ?? "").trim();
  const requestId = (sp.get("requestId") ?? "").trim();
  const statusFilter = (sp.get("status") ?? "").trim();
  const from = (sp.get("from") ?? "").trim();
  const to = (sp.get("to") ?? "").trim();
  const db =
    type === "system" || type === "access" || type === "login" || type === "tasks"
      ? getObsDb()
      : getDb();

  const args: (string | number)[] = [];
  let where = "WHERE 1=1";

  let headers: string[] = [];
  let lines: string[] = [];

  if (type === "system") {
    if (level) {
      where += " AND level = ?";
      args.push(level);
    }
    if (requestId) {
      where += " AND request_id = ?";
      args.push(requestId);
    }
    if (q) {
      where += " AND (message LIKE ? OR component LIKE ? OR event_type LIKE ? OR request_id LIKE ?)";
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      where += " AND created_at >= ?";
      args.push(`${from}T00:00:00.000Z`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      where += " AND created_at <= ?";
      args.push(`${to}T23:59:59.999Z`);
    }
    headers = ["时间(UTC)", "级别", "组件", "事件", "RequestID", "消息", "实例"];
    const rows = db
      .prepare(`SELECT created_at, level, component, event_type, request_id, message, instance_id FROM obs_system_logs ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, MAX_EXPORT) as Array<Record<string, unknown>>;
    lines = rows.map((r) =>
      [r.created_at, r.level, r.component, r.event_type, r.request_id, r.message, r.instance_id]
        .map(safeCsvCell)
        .join(",")
    );
  } else if (type === "access") {
    if (requestId) {
      where += " AND request_id = ?";
      args.push(requestId);
    }
    if (statusFilter === "5xx") {
      where += " AND status >= 500";
    } else if (statusFilter === "4xx") {
      where += " AND status >= 400 AND status < 500";
    } else if (statusFilter === "slow") {
      where += " AND duration_ms >= 1000";
    }
    if (q) {
      where += " AND (route_template LIKE ? OR path LIKE ? OR message LIKE ? OR request_id LIKE ? OR ip LIKE ?)";
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      where += " AND occurred_at >= ?";
      args.push(`${from}T00:00:00.000Z`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      where += " AND occurred_at <= ?";
      args.push(`${to}T23:59:59.999Z`);
    }
    headers = ["时间(UTC)", "方法", "路由模板", "状态码", "耗时(ms)", "IP", "RequestID", "消息"];
    const rows = db
      .prepare(`SELECT occurred_at, method, route_template, status, duration_ms, ip, request_id, message FROM obs_http_error_events ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, MAX_EXPORT) as Array<Record<string, unknown>>;
    lines = rows.map((r) =>
      [r.occurred_at, r.method, r.route_template, r.status, r.duration_ms, r.ip, r.request_id, r.message]
        .map(safeCsvCell)
        .join(",")
    );
  } else if (type === "login") {
    if (result && ["success", "failure", "blocked"].includes(result)) {
      where += " AND result = ?";
      args.push(result);
    }
    if (requestId) {
      where += " AND request_id = ?";
      args.push(requestId);
    }
    if (q) {
      where += " AND (ip LIKE ? OR reason_code LIKE ? OR identifier_hash LIKE ? OR user_id LIKE ? OR request_id LIKE ?)";
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      where += " AND occurred_at >= ?";
      args.push(`${from}T00:00:00.000Z`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      where += " AND occurred_at <= ?";
      args.push(`${to}T23:59:59.999Z`);
    }
    headers = ["时间(UTC)", "身份类型", "结果", "事件", "原因码", "账号摘要", "IP", "RequestID"];
    const rows = db
      .prepare(`SELECT occurred_at, actor_type, result, event_type, reason_code, identifier_hash, ip, request_id FROM obs_login_events ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, MAX_EXPORT) as Array<Record<string, unknown>>;
    lines = rows.map((r) =>
      [r.occurred_at, r.actor_type, r.result, r.event_type, r.reason_code, r.identifier_hash, r.ip, r.request_id]
        .map(safeCsvCell)
        .join(",")
    );
  } else if (type === "tasks") {
    if (statusFilter) {
      where += " AND status = ?";
      args.push(statusFilter);
    }
    if (requestId) {
      where += " AND request_id = ?";
      args.push(requestId);
    }
    if (q) {
      where += " AND (job_key LIKE ? OR run_id LIKE ? OR detail LIKE ? OR error_code LIKE ?)";
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    headers = ["开始时间(UTC)", "任务名", "状态", "耗时(ms)", "错误码", "详情", "实例"];
    const rows = db
      .prepare(`SELECT started_at, job_key, status, duration_ms, error_code, detail, instance_id FROM obs_task_runs ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, MAX_EXPORT) as Array<Record<string, unknown>>;
    lines = rows.map((r) =>
      [r.started_at, r.job_key, r.status, r.duration_ms, r.error_code, r.detail, r.instance_id]
        .map(safeCsvCell)
        .join(",")
    );
  } else {
    if (level && ["info", "warn", "danger"].includes(level)) {
      where += " AND level = ?";
      args.push(level);
    }
    if (requestId) {
      where += " AND request_id = ?";
      args.push(requestId);
    }
    if (q) {
      where += " AND (username LIKE ? OR action LIKE ? OR target LIKE ? OR detail LIKE ? OR ip LIKE ?)";
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      where += " AND created_at >= ?";
      args.push(`${from} 00:00:00`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      where += " AND created_at <= ?";
      args.push(`${to} 23:59:59`);
    }
    headers = ["时间", "级别", "操作人", "操作", "对象", "详情", "IP", "RequestID"];
    const rows = db
      .prepare(`SELECT created_at, level, username, action, target, detail, ip, request_id FROM admin_logs ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, MAX_EXPORT) as Array<Record<string, unknown>>;
    lines = rows.map((r) =>
      [r.created_at, r.level, r.username, r.action, r.target, r.detail, r.ip, r.request_id]
        .map(safeCsvCell)
        .join(",")
    );
  }

  const csv = "\uFEFF" + [headers.join(","), ...lines].join("\r\n");
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

  logAdmin(
    guard.session,
    "logs.export",
    type,
    `导出 ${type} 日志 ${lines.length} 条`,
    getClientIp(req),
    "warn"
  );

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="obs-${type}-logs-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
