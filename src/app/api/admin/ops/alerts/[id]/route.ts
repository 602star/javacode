import { NextRequest, NextResponse } from "next/server";
import { getObsDb } from "@/lib/obs-db";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const { id } = await context.params;
  const eventId = Number(id);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return NextResponse.json({ error: "无效的告警 ID" }, { status: 400 });
  }

  let body: { action?: "ack" | "silence" | "resolve"; silenceMinutes?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getObsDb();
  const nowIso = new Date().toISOString();

  if (body.action === "ack") {
    db.prepare(
      `UPDATE obs_alert_events
       SET status = 'acknowledged', acked_by = ?, acked_at = ?
       WHERE id = ?`
    ).run(guard.session.username, nowIso, eventId);
  } else if (body.action === "silence") {
    const mins = Math.min(Math.max(Number(body.silenceMinutes ?? 60) || 60, 5), 1440);
    const untilIso = new Date(Date.now() + mins * 60 * 1000).toISOString();
    db.prepare(
      `UPDATE obs_alert_events
       SET status = 'silenced', silenced_until = ?, acked_by = ?, acked_at = ?
       WHERE id = ?`
    ).run(untilIso, guard.session.username, nowIso, eventId);
  } else if (body.action === "resolve") {
    db.prepare(
      `UPDATE obs_alert_events
       SET status = 'resolved', resolved_at = ?
       WHERE id = ?`
    ).run(nowIso, eventId);
  } else {
    return NextResponse.json({ error: "不支持的操作" }, { status: 400 });
  }

  logAdmin(
    guard.session,
    `alerts.${body.action}`,
    String(eventId),
    `告警事件 #${eventId} 执行 ${body.action}`,
    getClientIp(req),
    "info"
  );

  return NextResponse.json({ ok: true });
}
