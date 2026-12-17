import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth";
import { deleteBundle, updateBundle } from "@/lib/bundles";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const bundleId = Number(id);
  if (!Number.isFinite(bundleId) || bundleId <= 0) {
    return NextResponse.json({ error: "无效的套餐 ID" }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const res = updateBundle(bundleId, body);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }

  logAdmin(
    session,
    "bundle.update",
    `#${bundleId}`,
    `${String(body.title ?? "").trim()}（${String(body.price ?? "").trim()}）`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const bundleId = Number(id);
  if (!Number.isFinite(bundleId) || bundleId <= 0) {
    return NextResponse.json({ error: "无效的套餐 ID" }, { status: 400 });
  }

  const res = deleteBundle(bundleId);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 404 });
  }

  logAdmin(
    session,
    "bundle.delete",
    `#${bundleId}`,
    res.title,
    getClientIp(req),
    "warn"
  );
  return NextResponse.json({ ok: true });
}
