import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import { createBundle, listBundles } from "@/lib/bundles";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function GET() {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  const bundles = listBundles({ onlyEnabled: false });
  const projects = getDb()
    .prepare(
      `SELECT id, title, price, status, category
         FROM projects
        WHERE deleted_at IS NULL
        ORDER BY sort_order DESC, updated_at DESC`
    )
    .all() as Array<{
    id: string;
    title: string;
    price: string | null;
    status: string;
    category: string;
  }>;

  return NextResponse.json({ bundles, projects });
}

export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const res = createBundle(body);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }

  logAdmin(
    session,
    "bundle.create",
    `#${res.id}`,
    `${String(body.title ?? "").trim()}（${String(body.price ?? "").trim()}）`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, id: res.id });
}
