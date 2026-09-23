import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * 健康检查：供负载均衡 / 监控探活。
 * 校验数据库可读写（不只是进程存活），返回 200 / 503。
 */
export async function GET() {
  const started = Date.now();
  try {
    const db = getDb();
    const row = db.prepare("SELECT COUNT(*) AS c FROM projects").get() as {
      c: number;
    };

    return NextResponse.json(
      {
        status: "ok",
        uptimeSec: Math.round(process.uptime()),
        dbLatencyMs: Date.now() - started,
        projects: row.c,
        time: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    // health 通常公开：只回固定文案，内部错误（SQLite 报错串、路径）仅写日志
    console.error("[health] 健康检查失败", err);
    return NextResponse.json(
      {
        status: "error",
        message: "数据库不可用",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
