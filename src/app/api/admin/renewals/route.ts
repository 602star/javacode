import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const status = req.nextUrl.searchParams.get("status") || "pending";
  const db = getDb();
  const where = status === "all" ? "" : "WHERE r.status = ?";
  const args = status === "all" ? [] : [status];

  const rows = db
    .prepare(
      `SELECT r.*, p.title AS project_title, u.email AS user_email, g.expires_at, g.download_count, g.max_downloads
         FROM grant_renewal_requests r
         LEFT JOIN projects p ON p.id = r.project_id
         LEFT JOIN users u ON u.id = r.user_id
         LEFT JOIN access_grants g ON g.id = r.grant_id
        ${where}
        ORDER BY r.id DESC
        LIMIT 50`
    )
    .all(...args);

  return NextResponse.json({ renewals: rows });
}
