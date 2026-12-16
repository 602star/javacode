import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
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
  const faqId = Number(id);
  if (!Number.isFinite(faqId)) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }

  let body: { question?: string; answer?: string; sortOrder?: number; enabled?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const question = String(body.question ?? "").trim().slice(0, 200);
  const answer = String(body.answer ?? "").trim().slice(0, 2000);
  if (!question || !answer) {
    return NextResponse.json({ error: "问题与回答均不能为空" }, { status: 400 });
  }
  const sortOrder = Math.floor(Number(body.sortOrder ?? 0) || 0);
  const enabled = body.enabled === false ? 0 : 1;

  const r = getDb()
    .prepare(
      "UPDATE faqs SET question = ?, answer = ?, sort_order = ?, enabled = ? WHERE id = ?"
    )
    .run(question, answer, sortOrder, enabled, faqId);
  if (r.changes === 0) {
    return NextResponse.json({ error: "FAQ 不存在" }, { status: 404 });
  }

  logAdmin(session, "faq.update", String(faqId), question, getClientIp(req));
  revalidatePath("/");
  revalidatePath("/redeem");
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
  const faqId = Number(id);
  if (!Number.isFinite(faqId)) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }

  const r = getDb().prepare("DELETE FROM faqs WHERE id = ?").run(faqId);
  if (r.changes === 0) {
    return NextResponse.json({ error: "FAQ 不存在" }, { status: 404 });
  }

  logAdmin(session, "faq.delete", String(faqId), "删除 FAQ", getClientIp(req), "warn");
  revalidatePath("/");
  revalidatePath("/redeem");
  return NextResponse.json({ ok: true });
}
