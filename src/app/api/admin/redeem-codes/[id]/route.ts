import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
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
  let body: { action?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const codeId = Number(id);
  const existing = db
    .prepare("SELECT id, code, status, code_type FROM redeem_codes WHERE id = ?")
    .get(codeId) as
    | { id: number; code: string; status: string; code_type?: string }
    | undefined;
  if (!existing) {
    return NextResponse.json({ error: "兑换码不存在" }, { status: 404 });
  }

  const action = body.action;
  if (action === "use") {
    const r = db
      .prepare(
        "UPDATE redeem_codes SET status='used', redeemed_at=datetime('now','localtime') WHERE id=? AND status='unused'"
      )
      .run(codeId);
    if (r.changes === 0) {
      return NextResponse.json({ error: "仅未使用状态的兑换码可核销" }, { status: 409 });
    }
  } else if (action === "reset") {
    db.transaction(() => {
      if (existing.code_type === "any") {
        db.prepare(
          "UPDATE redeem_codes SET status='unused', project_id='*', redeemed_at=NULL, redeemed_ip=NULL, issued_order_no=NULL WHERE id=?"
        ).run(codeId);
      } else {
        db.prepare(
          "UPDATE redeem_codes SET status='unused', redeemed_at=NULL, redeemed_ip=NULL, issued_order_no=NULL WHERE id=?"
        ).run(codeId);
      }
      // 同步撤销该兑换码此前签发的凭证，防止旧码重置后原下载链接仍有效
      db.prepare("UPDATE access_grants SET revoked = 1 WHERE code = ?").run(
        existing.code
      );
    })();
  } else if (action === "disable") {
    const r = db
      .prepare("UPDATE redeem_codes SET status='disabled' WHERE id=? AND status='unused'")
      .run(codeId);
    if (r.changes === 0) {
      return NextResponse.json({ error: "仅未使用状态的兑换码可禁用" }, { status: 409 });
    }
  } else if (action === "enable") {
    const r = db
      .prepare("UPDATE redeem_codes SET status='unused' WHERE id=? AND status='disabled'")
      .run(codeId);
    if (r.changes === 0) {
      return NextResponse.json({ error: "仅已禁用状态的兑换码可重新启用" }, { status: 409 });
    }
  } else {
    return NextResponse.json({ error: "未知操作" }, { status: 400 });
  }

  logAdmin(session, `code.${action}`, String(codeId), existing.code, getClientIp(req));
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
  const db = getDb();
  const codeId = Number(id);
  const existing = db
    .prepare("SELECT code FROM redeem_codes WHERE id = ?")
    .get(codeId) as { code: string } | undefined;
  db.prepare("DELETE FROM redeem_codes WHERE id = ?").run(codeId);
  logAdmin(session, "code.delete", String(id), existing?.code ?? null, getClientIp(req));
  return NextResponse.json({ ok: true });
}
