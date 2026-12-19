import { NextRequest, NextResponse } from "next/server";
import { getObsDb } from "@/lib/obs-db";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  let body: {
    id?: number;
    enabled?: boolean;
    threshold?: number;
    recovery_threshold?: number | null;
    for_seconds?: number;
    cooldown_seconds?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ruleId = Number(body.id);
  if (!Number.isInteger(ruleId) || ruleId <= 0) {
    return NextResponse.json({ error: "无效的规则 ID" }, { status: 400 });
  }

  const db = getObsDb();
  const existing = db
    .prepare(`SELECT * FROM obs_alert_rules WHERE id = ?`)
    .get(ruleId) as { id: number; rule_key: string; name: string } | undefined;
  if (!existing) {
    return NextResponse.json({ error: "规则不存在" }, { status: 404 });
  }

  const updates: string[] = [];
  const args: (string | number | null)[] = [];

  if (typeof body.enabled === "boolean") {
    updates.push("enabled = ?");
    args.push(body.enabled ? 1 : 0);
  }
  if (typeof body.threshold === "number" && Number.isFinite(body.threshold)) {
    updates.push("threshold = ?");
    args.push(body.threshold);
  }
  if (body.recovery_threshold === null) {
    updates.push("recovery_threshold = NULL");
  } else if (
    typeof body.recovery_threshold === "number" &&
    Number.isFinite(body.recovery_threshold)
  ) {
    updates.push("recovery_threshold = ?");
    args.push(body.recovery_threshold);
  }
  if (typeof body.for_seconds === "number" && body.for_seconds >= 0 && body.for_seconds <= 86400) {
    updates.push("for_seconds = ?");
    args.push(Math.round(body.for_seconds));
  }
  if (body.cooldown_seconds !== undefined) {
    if (
      typeof body.cooldown_seconds !== "number" ||
      !Number.isFinite(body.cooldown_seconds) ||
      body.cooldown_seconds < 60 ||
      body.cooldown_seconds > 86400
    ) {
      return NextResponse.json(
        { error: "冷却时间必须在 60 到 86400 秒之间" },
        { status: 400 }
      );
    }
    updates.push("cooldown_seconds = ?");
    args.push(Math.round(body.cooldown_seconds));
  }

  if (updates.length === 0) {
    return NextResponse.json({ error: "没有需要更新的字段" }, { status: 400 });
  }

  updates.push("updated_by = ?", "updated_at = ?");
  args.push(guard.session.username, new Date().toISOString(), ruleId);

  db.prepare(`UPDATE obs_alert_rules SET ${updates.join(", ")} WHERE id = ?`).run(...args);

  logAdmin(
    guard.session,
    "alerts.rule_update",
    existing.rule_key,
    `更新告警规则「${existing.name}」`,
    getClientIp(req),
    "warn"
  );

  return NextResponse.json({ ok: true });
}
