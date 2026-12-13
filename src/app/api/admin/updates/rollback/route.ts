import { NextRequest, NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { rollbackToVersion } from "@/lib/updater/engine";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  let body: { version?: string; confirm?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  if (body.confirm !== true || !body.version?.trim()) {
    return NextResponse.json({ error: "请指定目标版本并确认回滚" }, { status: 400 });
  }

  const res = rollbackToVersion({
    version: body.version.trim(),
    actor: guard.session.username,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 409 });
  }

  logAdmin(
    guard.session,
    "system.update_rollback",
    res.targetVersion,
    `回滚至 v${res.targetVersion} (${res.taskId})，即将重启`,
    getClientIp(req),
    "danger"
  );

  return NextResponse.json(res);
}
