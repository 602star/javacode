import { NextRequest, NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { sendBarkNotification } from "@/lib/observability/bark";
import { OBS_CONFIG } from "@/lib/observability/config";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const result = await sendBarkNotification(
    {
      eventKind: "test",
      title: `[测试通知] ${OBS_CONFIG.service}`,
      body: `管理员 ${guard.session.username} 于 ${new Date().toLocaleString("zh-CN")} 发起 Bark 通道联通性测试（实例 ${OBS_CONFIG.instanceId}）。`,
    },
    { ignoreEnabledFlag: true, maxAttempts: 1 }
  );

  logAdmin(
    guard.session,
    "alerts.bark_test",
    "bark",
    result.ok ? `测试成功: ${result.message}` : `测试失败: ${result.message}`,
    getClientIp(req),
    result.ok ? "info" : "warn"
  );

  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
