import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { listFaqs } from "@/lib/faqs";
import { requireAdmin, requireOperator, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function GET() {
  const session = await requireAdmin();
  if (!session) return unauthorized();
  return NextResponse.json({ faqs: listFaqs(false) });
}

export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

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

  const info = getDb()
    .prepare(
      "INSERT INTO faqs (question, answer, sort_order, enabled) VALUES (?, ?, ?, ?)"
    )
    .run(question, answer, sortOrder, enabled);

  logAdmin(session, "faq.create", String(info.lastInsertRowid), question, getClientIp(req));
  revalidatePath("/");
  revalidatePath("/redeem");
  return NextResponse.json({ ok: true, id: Number(info.lastInsertRowid) });
}
