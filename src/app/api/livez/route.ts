import { NextResponse } from "next/server";
import { OBS_CONFIG } from "@/lib/observability/config";

export const dynamic = "force-dynamic";

/**
 * 本地存活探针（设计基线 7.1）：
 * 仅检测 Node 进程能否应答，不查数据库，避免因短暂 IO 抖动误触发容器重启。
 */
export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: OBS_CONFIG.service,
      uptimeSec: Math.round(process.uptime()),
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
