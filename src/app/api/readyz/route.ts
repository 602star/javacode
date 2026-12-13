import { NextResponse } from "next/server";
import { sampleSqliteHealth } from "@/lib/observability/sqlite-metrics";
import { logger } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";

/**
 * 依赖就绪探针（设计基线 7.1）：
 * 检测数据库可访问性，对外仅返回必要状态，防止泄露内部拓扑与路径。
 */
export async function GET() {
  const sqlite = sampleSqliteHealth();
  if (!sqlite.ok) {
    logger.error("readyz 数据库探测失败", {
      component: "health-probe",
      eventType: "readyz.failed",
      extra: { pingMs: sqlite.pingMs, error: sqlite.lastError },
    });
    return NextResponse.json(
      {
        status: "not_ready",
        checks: { database: "error" },
        time: new Date().toISOString(),
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      status: "ready",
      checks: { database: "ok" },
      dbLatencyMs: sqlite.pingMs,
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
