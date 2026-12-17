import { NextRequest, NextResponse } from "next/server";
import { getUserSession, userUnauthorized } from "@/lib/user-auth";
import { listFavoriteProjects, toggleFavorite } from "@/lib/favorites";
import { getDb } from "@/lib/db";
import { PUBLIC_PUBLISHED_WHERE } from "@/lib/projects";

export async function GET() {
  const user = await getUserSession();
  if (!user) return userUnauthorized();
  const favorites = listFavoriteProjects(user.id);
  return NextResponse.json({ favorites });
}

export async function POST(req: NextRequest) {
  const user = await getUserSession();
  if (!user) return userUnauthorized();

  let body: { projectId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const projectId = String(body.projectId ?? "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "缺少项目 ID" }, { status: 400 });
  }

  const exists = getDb()
    .prepare(`SELECT id FROM projects WHERE id = ? AND ${PUBLIC_PUBLISHED_WHERE}`)
    .get(projectId);
  if (!exists) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  const res = toggleFavorite(user.id, projectId);
  return NextResponse.json({ ok: true, ...res });
}
