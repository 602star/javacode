import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** 列出最近的群发批次及实时进度统计 */
export async function GET() {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  const db = getDb();
  const campaigns = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM email_outbox o WHERE o.campaign_id = c.id AND o.status = 'pending') AS pending_count
         FROM email_campaigns c
        ORDER BY c.id DESC
        LIMIT 50`
    )
    .all();

  const optOutCount = (
    db.prepare("SELECT COUNT(*) AS c FROM email_unsubscribes").get() as { c: number }
  ).c;

  return NextResponse.json({ campaigns, optOutCount });
}
