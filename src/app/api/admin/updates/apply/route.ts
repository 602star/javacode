import { NextRequest, NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { startApplyUpdate } from "@/lib/updater/engine";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  let body: { version?: string; confirm?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    // allow empty body
  }

  if (body.confirm !== true) {
    return NextResponse.json({ error: "请先确认执行系统更新" }, { status: 400 });
  }

  const res = startApplyUpdate({
    targetVersion: typeof body.version === "string" ? body.version : undefined,
    actor: guard.session.username,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 409 });
  }

  logAdmin(
    guard.session,
    "system.update_apply",
    body.version || "latest",
    `启动自更新任务 ${res.taskId}`,
    getClientIp(req),
    "danger"
  );

  return NextResponse.json({ ok: true, taskId: res.taskId }, { status: 202 });
}
