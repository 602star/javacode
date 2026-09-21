import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { isMailConfigured } from "@/lib/mailer";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const status = req.nextUrl.searchParams.get("status") || "";
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(
      Number(req.nextUrl.searchParams.get("pageSize") ?? DEFAULT_PAGE_SIZE) ||
        DEFAULT_PAGE_SIZE,
      1
    ),
    MAX_PAGE_SIZE
  );

  const db = getDb();

  let where = "WHERE 1=1";
  const args: string[] = [];
  if (status) {
    where += " AND status = ?";
    args.push(status);
  }

  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM email_outbox ${where}`).get(...args) as {
      c: number;
    }
  ).c;

  const rows = db
    .prepare(
      `SELECT * FROM email_outbox ${where} ORDER BY id DESC LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({
    emails: rows,
    total,
    page,
    pageSize,
    configured: isMailConfigured(),
  });
}
