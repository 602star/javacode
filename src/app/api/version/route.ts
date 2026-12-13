import { NextResponse } from "next/server";
import { getRuntimeVersion } from "@/lib/updater/version";

export const dynamic = "force-dynamic";

/**
 * 当前运行版本与构建标识（供前端重启后轮询核对是否已切换至目标版本）。
 */
export async function GET() {
  const info = getRuntimeVersion();
  return NextResponse.json(
    {
      ...info,
      uptimeSec: Math.round(process.uptime()),
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
