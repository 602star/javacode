import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireSuper } from "@/lib/auth";
import { invalidateIpBlacklistCache } from "@/lib/ip-block";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function GET() {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  const list = getDb()
    .prepare("SELECT * FROM ip_blacklist ORDER BY id DESC LIMIT 200")
    .all();
  return NextResponse.json({ list });
}

export async function POST(req: NextRequest) {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  let body: { ip?: string; reason?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ip = String(body.ip ?? "").trim().slice(0, 64);
  if (!ip || !/^[0-9a-fA-F.:]+$/.test(ip)) {
    return NextResponse.json({ error: "请输入有效的 IPv4/IPv6 地址" }, { status: 400 });
  }
  const reason = String(body.reason ?? "").trim().slice(0, 200) || null;

  getDb()
    .prepare(
      `INSERT INTO ip_blacklist (ip, reason, created_by) VALUES (?, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET reason = excluded.reason, created_by = excluded.created_by`
    )
    .run(ip, reason, auth.session.username);
  invalidateIpBlacklistCache();

  logAdmin(
    auth.session,
    "system.ip_block",
    ip,
    `拉黑 IP：${ip}${reason ? `（${reason}）` : ""}`,
    getClientIp(req),
    "warn"
  );
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  const ip = (req.nextUrl.searchParams.get("ip") ?? "").trim();
  if (!ip) {
    return NextResponse.json({ error: "缺少 ip 参数" }, { status: 400 });
  }
  getDb().prepare("DELETE FROM ip_blacklist WHERE ip = ?").run(ip);
  invalidateIpBlacklistCache();

  logAdmin(
    auth.session,
    "system.ip_unblock",
    ip,
    `解除拉黑 IP：${ip}`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}
