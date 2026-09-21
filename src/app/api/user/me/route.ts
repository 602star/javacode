import { NextResponse } from "next/server";
import { getUserSession } from "@/lib/user-auth";
import { listGrantsByUser, checkGrantState } from "@/lib/grants";

export async function GET() {
  const user = await getUserSession();
  if (!user) return NextResponse.json({ user: null, grants: [] });

  const grants = listGrantsByUser(user.id).map((g) => {
    const state = checkGrantState(g);
    return {
      id: g.id,
      projectId: g.project_id,
      projectTitle: g.project_title,
      projectCover: g.project_cover,
      code: g.code,
      createdAt: g.created_at,
      expiresAt: g.expires_at,
      downloadCount: g.download_count,
      maxDownloads: g.max_downloads,
      revoked: Boolean(g.revoked),
      active: state.ok,
      inactiveReason: state.ok ? null : state.message,
      downloadUrl: `/api/download/${g.token}`,
    };
  });

  return NextResponse.json({
    user: { id: user.id, email: user.email, nickname: user.nickname },
    grants,
  });
}
