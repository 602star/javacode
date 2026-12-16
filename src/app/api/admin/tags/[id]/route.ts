import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth";
import { deleteTag, updateTag } from "@/lib/tags";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const tagId = Number(id);
  if (!Number.isFinite(tagId)) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }

  let body: { name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const result = updateTag(tagId, String(body.name ?? ""));
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  // 说明：重命名会同步更新所有项目上的同名标签
  logAdmin(session, "tag.rename", String(tagId), String(body.name ?? ""), getClientIp(req));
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
  const tagId = Number(id);
  if (!Number.isFinite(tagId)) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }

  const ok = deleteTag(tagId);
  if (!ok) {
    return NextResponse.json({ error: "标签不存在" }, { status: 404 });
  }

  logAdmin(session, "tag.delete", String(tagId), null, getClientIp(req));
  return NextResponse.json({ ok: true });
}
