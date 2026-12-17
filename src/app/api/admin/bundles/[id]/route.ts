import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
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
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  // 轻量上下架开关：仅传 { enabled: boolean } 时直接切换可见性，
  // 避免套餐中包含已软删项目时无法隐藏该套餐。
  const bodyKeys = Object.keys(body);
  if (
    bodyKeys.length === 1 &&
    bodyKeys[0] === "enabled" &&
    typeof body.enabled === "boolean"
  ) {
    const db = getDb();
    const existing = db
      .prepare("SELECT id, title FROM project_bundles WHERE id = ?")
      .get(bundleId) as { id: number; title: string } | undefined;
    if (!existing) {
      return NextResponse.json({ error: "套餐不存在" }, { status: 404 });
    }
    db.prepare(
      `UPDATE project_bundles
          SET enabled = ?, updated_at = datetime('now','localtime')
        WHERE id = ?`
    ).run(body.enabled ? 1 : 0, bundleId);

    revalidatePath("/");
    logAdmin(
      session,
      "bundle.toggle",
      `#${bundleId}`,
      `${existing.title} → ${body.enabled ? "前台展示" : "已隐藏"}`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, enabled: body.enabled });
  }

  const res = updateBundle(bundleId, body);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }

  revalidatePath("/");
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

  revalidatePath("/");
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
