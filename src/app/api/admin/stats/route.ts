import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";

export async function GET() {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const count = (sql: string) =>
    (db.prepare(sql).get() as { c: number }).c;

  return NextResponse.json({
    projects: count("SELECT COUNT(*) AS c FROM projects"),
    codes: count("SELECT COUNT(*) AS c FROM redeem_codes"),
    usedCodes: count(
      "SELECT COUNT(*) AS c FROM redeem_codes WHERE status = 'used'"
    ),
    unusedCodes: count(
      "SELECT COUNT(*) AS c FROM redeem_codes WHERE status = 'unused'"
    ),
    totalViews: count(
      "SELECT COALESCE(SUM(views), 0) AS c FROM projects"
    ),
    redeemSuccess: count(
      "SELECT COUNT(*) AS c FROM redeem_logs WHERE result = 'success'"
    ),
    redeemFail: count(
      "SELECT COUNT(*) AS c FROM redeem_logs WHERE result = 'fail'"
    ),
    pageViews: count("SELECT COUNT(*) AS c FROM page_views"),
    todayViews: count(
      "SELECT COUNT(*) AS c FROM page_views WHERE date(created_at) = date('now','localtime')"
    ),
  });
}
