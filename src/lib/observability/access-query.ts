import { getObsDb } from "@/lib/obs-db";
import { maskIp, safePath } from "./audience";
import { redactString } from "./redact";
import { flushAccess } from "./access";

export function accessQuery(sp: URLSearchParams, limit: number, cursor = 0, exporting = false) {
  flushAccess();
  const db = getObsDb();
  const args: (string | number)[] = [];
  const filters = ["1"];
  const add = (clause: string, ...values: (string | number)[]) => {
    filters.push(clause);
    args.push(...values);
  };
  const param = (key: string) => sp.get(key)?.trim().slice(0, 120) || "";
  const status = param("status");
  if (/^[2345]xx$/.test(status))
    add("status BETWEEN ? AND ?", Number(status[0]) * 100, Number(status[0]) * 100 + 99);
  if (status === "slow") add("duration_ms>=1000");
  if (status === "issues") add("(status>=400 OR duration_ms>=1000)");
  if (param("method")) add("method=?", param("method"));
  if (param("requestId")) add("request_id=?", param("requestId"));
  if (param("ip")) add("ip LIKE ?", (maskIp(param("ip")) || param("ip")) + "%");
  const scope = param("scope");
  if (scope === "bot") add("bot='1'");
  if (scope === "admin") add("(path LIKE '/admin%' OR path LIKE '/api/admin/%')");
  if (scope === "api") add("path LIKE '/api/%'");
  if (scope === "web") add("path NOT LIKE '/api/%' AND path NOT LIKE '/admin%'");
  if (param("q")) {
    const q = "%" + param("q") + "%";
    add(
      "(route_template LIKE ? OR path LIKE ? OR message LIKE ? OR request_id LIKE ? OR ip LIKE ?)",
      q,
      q,
      q,
      q,
      q,
    );
  }
  for (const key of ["from", "to"]) {
    const value = param(key);
    if (!value) continue;
    const ms = Date.parse(value);
    if (Number.isFinite(ms))
      add(
        key === "from" ? "occurred_at>=?" : "occurred_at<?",
        new Date(ms + (key === "to" && value.length === 10 ? 86400000 : 0)).toISOString(),
      );
  }
  const base = " FROM obs_http_error_events WHERE " + filters.join(" AND ");
  const summary =
    exporting || cursor
      ? null
      : (db
          .prepare(
            "SELECT COUNT(*) total, count(*) FILTER(WHERE status BETWEEN 200 AND 299) success, count(*) FILTER(WHERE status BETWEEN 400 AND 499) client, count(*) FILTER(WHERE status>=500) server, count(*) FILTER(WHERE duration_ms>=1000) slow, round(avg(duration_ms),1) mean" +
              base,
          )
          .get(...args) as Record<string, number> | null);
  if (summary?.total)
    summary.p95 = (
      db
        .prepare("SELECT duration_ms" + base + " ORDER BY duration_ms LIMIT 1 OFFSET ?")
        .get(...args, Math.ceil(summary.total * 0.95) - 1) as { duration_ms: number }
    ).duration_ms;
  if (cursor) args.push(cursor);
  const raw = db
    .prepare("SELECT *" + base + (cursor ? " AND id<?" : "") + " ORDER BY id DESC LIMIT ?")
    .all(...args, limit) as Record<string, unknown>[];
  const rows = raw.map((row): Record<string, unknown> => ({
    ...row,
    message: row.message ? redactString(String(row.message)) : null,
    path: safePath(String(row.path)),
    route_template: safePath(String(row.route_template)),
    ip: maskIp(String(row.ip)),
    user_agent: undefined,
  }));
  return { summary, rows };
}
