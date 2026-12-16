import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth";
import { deleteCategory, updateCategory } from "@/lib/categories";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { slug } = await params;
  let body: { label?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const result = updateCategory(slug, String(body.label ?? ""));
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  logAdmin(session, "category.update", slug, String(body.label ?? ""), getClientIp(req));
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { slug } = await params;
  const result = deleteCategory(slug);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  logAdmin(session, "category.delete", slug, null, getClientIp(req));
  return NextResponse.json({ ok: true });
}
