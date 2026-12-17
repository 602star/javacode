import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, requireOperator, unauthorized } from "@/lib/auth";
import { createCategory } from "@/lib/categories";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function GET() {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const categories = getDb()
    .prepare(
      `SELECT c.slug, c.label, c.sort,
              (SELECT COUNT(*) FROM projects p WHERE p.category = c.slug AND p.deleted_at IS NULL) AS project_count
         FROM categories c
        ORDER BY c.sort ASC, c.slug ASC`
    )
    .all();

  return NextResponse.json({ categories });
}

export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: { slug?: string; label?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const result = createCategory(String(body.slug ?? ""), String(body.label ?? ""));
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  logAdmin(
    session,
    "category.create",
    String(body.slug ?? ""),
    String(body.label ?? ""),
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}
