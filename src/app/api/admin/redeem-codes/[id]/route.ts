import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  let body: { action?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const codeId = Number(id);
  const existing = db
    .prepare("SELECT id, code_type FROM redeem_codes WHERE id = ?")
    .get(codeId) as { id: number; code_type?: string } | undefined;
  if (!existing) {
    return NextResponse.json({ error: "兑换码不存在" }, { status: 404 });
  }

  const action = body.action;
  if (action === "use") {
    db.prepare(
      "UPDATE redeem_codes SET status='used', redeemed_at=datetime('now','localtime') WHERE id=? AND status='unused'"
    ).run(codeId);
  } else if (action === "reset") {
    if (existing.code_type === "any") {
      db.prepare(
        "UPDATE redeem_codes SET status='unused', project_id='*', redeemed_at=NULL, redeemed_ip=NULL, issued_order_no=NULL WHERE id=?"
      ).run(codeId);
    } else {
      db.prepare(
        "UPDATE redeem_codes SET status='unused', redeemed_at=NULL, redeemed_ip=NULL, issued_order_no=NULL WHERE id=?"
      ).run(codeId);
    }
  } else if (action === "disable") {
    db.prepare("UPDATE redeem_codes SET status='disabled' WHERE id=?").run(
      codeId
    );
  } else if (action === "enable") {
    db.prepare("UPDATE redeem_codes SET status='unused' WHERE id=?").run(codeId);
  } else {
    return NextResponse.json({ error: "未知操作" }, { status: 400 });
  }

  logAdmin(session, `code.${action}`, String(codeId), null, getClientIp(req));
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const db = getDb();
  db.prepare("DELETE FROM redeem_codes WHERE id = ?").run(Number(id));
  logAdmin(session, "code.delete", String(id), null, getClientIp(_req));
  return NextResponse.json({ ok: true });
}
