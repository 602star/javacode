import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireOperator, unauthorized } from "@/lib/auth";
import { createTag, listTagsWithCount } from "@/lib/tags";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function GET() {
  const session = await requireAdmin();
  if (!session) return unauthorized();
  return NextResponse.json({ tags: listTagsWithCount() });
}

export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: { name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const result = createTag(String(body.name ?? ""));
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  logAdmin(session, "tag.create", String(body.name ?? ""), null, getClientIp(req));
  return NextResponse.json({ ok: true });
}
