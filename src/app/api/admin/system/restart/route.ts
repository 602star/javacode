import { NextRequest, NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { startRestart } from "@/lib/updater/engine";
import { logger } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";

/**
 * 优雅退出当前 Node 进程，交由 Docker restart: unless-stopped 重启服务。
 */
export async function POST(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  let body: { confirm?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    // ignore
  }
  if (body.confirm !== true) {
    return NextResponse.json({ error: "请确认重启服务" }, { status: 400 });
  }

  const result = startRestart(guard.session.username);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });

  logAdmin(
    guard.session,
    "system.restart",
    null,
    `管理员 ${guard.session.username} 触发服务重启`,
    getClientIp(req),
    "danger"
  );
  logger.warn("管理员触发服务重启", {
    component: "updater",
    eventType: "system.restart",
    persist: true,
    extra: { actor: guard.session.username },
  });

  return NextResponse.json({
    ...result,
    message: "服务正在重启，预计数秒后恢复",
  });
}
