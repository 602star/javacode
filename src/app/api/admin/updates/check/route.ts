import { NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { checkForUpdates } from "@/lib/updater/engine";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  try {
    const result = await checkForUpdates();
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "检查更新失败" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
