import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { resendOutboxEmail } from "@/lib/mailer";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const emailId = Number(id);
  if (!Number.isFinite(emailId)) {
    return NextResponse.json({ error: "无效的邮件 ID" }, { status: 400 });
  }

  const res = await resendOutboxEmail(emailId);
  if (res.ok) {
    logAdmin(session, "email.resend", String(emailId), "重新发送邮件成功", getClientIp(req));
    return NextResponse.json({ ok: true, status: "sent" });
  }

  if (res.status === "not_found") {
    return NextResponse.json({ error: res.error }, { status: 404 });
  }

  logAdmin(
    session,
    "email.resend",
    String(emailId),
    `重发失败：${res.error}`,
    getClientIp(req),
    "warn"
  );
  return NextResponse.json(
    { ok: false, status: res.status, error: res.error },
    { status: res.status === "skipped" ? 400 : 502 }
  );
}
