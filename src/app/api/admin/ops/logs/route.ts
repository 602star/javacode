import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { getObsDb } from "@/lib/obs-db";
import { requireSuper } from "@/lib/auth";
import { logSink } from "@/lib/observability/log-sink";
import { opsJson } from "@/lib/observability/api-envelope";

export const dynamic = "force-dynamic";

export type LogCategory = "system" | "access" | "login" | "operations" | "tasks";

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  // 查询系统日志前先刷一次内存队列，减少延迟感
  logSink.flush();

  const sp = req.nextUrl.searchParams;
  const typeRaw = (sp.get("type") ?? "system").trim();
  const type: LogCategory = (
    ["system", "access", "login", "operations", "tasks"].includes(typeRaw)
      ? typeRaw
      : "system"
  ) as LogCategory;

  const limit = Math.min(Math.max(Number(sp.get("limit") ?? 50) || 50, 1), 200);
  const cursorId = Number(sp.get("cursor") ?? 0) || 0;
  const q = (sp.get("q") ?? "").trim().slice(0, 120);
  const level = (sp.get("level") ?? "").trim();
  const result = (sp.get("result") ?? "").trim();
  const requestId = (sp.get("requestId") ?? "").trim();
  const component = (sp.get("component") ?? "").trim();
  const ip = (sp.get("ip") ?? "").trim();
  const statusFilter = (sp.get("status") ?? "").trim();
  const from = (sp.get("from") ?? "").trim();
  const to = (sp.get("to") ?? "").trim();

  const db = type === "operations" ? getDb() : getObsDb();
  const args: (string | number)[] = [];
  let where = "WHERE 1=1";

  if (cursorId > 0) {
    where += " AND id < ?";
    args.push(cursorId);
  }

  let rows: Record<string, unknown>[] = [];
  let total = 0;

  if (type === "system") {
    if (level) {
      where += " AND level = ?";
      args.push(level);
    }
    if (component) {
      where += " AND component = ?";
      args.push(component);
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
    total = (db.prepare(`SELECT COUNT(*) AS c FROM obs_system_logs ${where}`).get(...args) as { c: number }).c;
    rows = db
      .prepare(`SELECT * FROM obs_system_logs ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, limit) as Record<string, unknown>[];
  } else if (type === "access") {
    if (requestId) {
      where += " AND request_id = ?";
      args.push(requestId);
    }
    if (ip) {
      where += " AND ip LIKE ?";
      args.push(`%${ip}%`);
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
    total = (db.prepare(`SELECT COUNT(*) AS c FROM obs_http_error_events ${where}`).get(...args) as { c: number }).c;
    rows = db
      .prepare(`SELECT * FROM obs_http_error_events ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, limit) as Record<string, unknown>[];
  } else if (type === "login") {
    if (result && ["success", "failure", "blocked"].includes(result)) {
      where += " AND result = ?";
      args.push(result);
    }
    if (requestId) {
      where += " AND request_id = ?";
      args.push(requestId);
    }
    if (ip) {
      where += " AND ip LIKE ?";
      args.push(`%${ip}%`);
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
    total = (db.prepare(`SELECT COUNT(*) AS c FROM obs_login_events ${where}`).get(...args) as { c: number }).c;
    rows = db
      .prepare(`SELECT * FROM obs_login_events ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, limit) as Record<string, unknown>[];
  } else if (type === "operations") {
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
    total = (db.prepare(`SELECT COUNT(*) AS c FROM admin_logs ${where}`).get(...args) as { c: number }).c;
    rows = db
      .prepare(`SELECT * FROM admin_logs ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, limit) as Record<string, unknown>[];
  } else {
    // tasks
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
    total = (db.prepare(`SELECT COUNT(*) AS c FROM obs_task_runs ${where}`).get(...args) as { c: number }).c;
    rows = db
      .prepare(`SELECT * FROM obs_task_runs ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, limit) as Record<string, unknown>[];
  }

  const nextCursor =
    rows.length === limit ? Number((rows[rows.length - 1] as { id?: number }).id ?? 0) || null : null;

  return opsJson(
    {
      type,
      rows,
      total,
      nextCursor,
    },
    {
      dataAsOf: new Date().toISOString(),
      source: `logs:${type}`,
      stale: false,
    }
  );
}
