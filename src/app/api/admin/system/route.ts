import { NextRequest, NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { getSystemInfo, checkIntegrity } from "@/lib/system-info";
import { getDb } from "@/lib/db";
import { getObsDb } from "@/lib/obs-db";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** 系统状态快照（含主机名 / 路径 / PID，仅超管可见） */
export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const withIntegrity = req.nextUrl.searchParams.get("integrity") === "1";

  const info = getSystemInfo();

  return NextResponse.json(
    {
      ...info,
      // 完整性检查可能扫描整库，仅在显式请求时才跑
      integrity: withIntegrity ? checkIntegrity() : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * WAL checkpoint。
 *
 * WAL 模式下未 checkpoint 的事务堆积在 -wal 文件里，长期运行会持续增长。
 * 手动触发一次 TRUNCATE checkpoint 可把它清空并回收磁盘。
 */
export async function POST(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  try {
    const db = getDb();
    const obsDb = getObsDb();
    const beforeInfo = getSystemInfo();
    const before = beforeInfo.database.walBytes + beforeInfo.obsDatabase.walBytes;

    // TRUNCATE 会等所有读事务结束后截断双库 WAL 文件
    db.pragma("wal_checkpoint(TRUNCATE)");
    obsDb.pragma("wal_checkpoint(TRUNCATE)");

    const afterInfo = getSystemInfo();
    const after = afterInfo.database.walBytes + afterInfo.obsDatabase.walBytes;
    const freed = Math.max(before - after, 0);

    logAdmin(
      guard.session,
      "system.wal_checkpoint",
      null,
      `WAL ${before} → ${after} 字节`,
      getClientIp(req),
      "warn"
    );

    return NextResponse.json({ ok: true, freed, walBytes: after });
  } catch (err) {
    return NextResponse.json(
      {
        error: "Checkpoint 失败",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
}