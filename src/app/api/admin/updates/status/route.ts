import { NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { getUpdaterOverview } from "@/lib/updater/engine";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  const { state, current } = getUpdaterOverview();
  return NextResponse.json(
    { state, currentVersion: current.version },
    { headers: { "Cache-Control": "no-store" } }
  );
}
