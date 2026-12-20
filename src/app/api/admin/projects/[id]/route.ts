import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireOperator } from "@/lib/auth";
import { parseProjectInput } from "@/lib/project-input";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import {
  findProjectMeta,
  purgeProjects,
  quickEditProject,
  restoreProject,
  setProjectStatus,
  trashProject,
  updateProject,
} from "@/lib/projects-repo";

/** 项目变更后刷新受影响的缓存页面（首页列表、详情、sitemap） */
function revalidateProject(id: string) {
  revalidatePath("/");
  revalidatePath(`/project/${id}`);
  revalidatePath("/sitemap.xml");
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const existing = findProjectMeta(id);
  if (!existing) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  const parsed = parseProjectInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const d = parsed.data;
  updateProject(id, d);

  const statusNote =
    existing.status !== d.status
      ? d.status === "published"
        ? "（上架）"
        : "（下架）"
      : "";
  logAdmin(session, "project.update", id, `${d.title}${statusNote}`, getClientIp(req));
  revalidateProject(id);
  return NextResponse.json({ ok: true });
}

/** 快捷上架 / 下架 / 恢复：仅改 status 或 deleted_at，不刷新 updated_at */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const existing = findProjectMeta(id);
  if (body.action === "restore") {
    if (!existing) {
      return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    }
    restoreProject(id);
    logAdmin(
      session,
      "project.restore",
      id,
      `从回收站恢复项目：${existing.title}`,
      getClientIp(req)
    );
    revalidateProject(id);
    return NextResponse.json({ ok: true, restored: true });
  }

  if (body.action === "quick_edit") {
    if (!existing || existing.deleted_at) {
      return NextResponse.json({ error: "项目不存在或已删除" }, { status: 404 });
    }
    if (typeof body.price !== "string" || typeof body.internalCode !== "string" || typeof body.adminNote !== "string") {
      return NextResponse.json({ error: "请提交价格、内部编码和备注" }, { status: 400 });
    }
    const price = body.price.trim();
    const code = body.internalCode.trim();
    const note = body.adminNote.trim();
    if (price.length > 32 || code.length > 64 || note.length > 2000) {
      return NextResponse.json({ error: "价格、内部编码或备注过长" }, { status: 400 });
    }
    quickEditProject(id, price, code, note);
    logAdmin(session, "project.quick_edit", id, existing.title, getClientIp(req));
    revalidateProject(id);
    return NextResponse.json({ ok: true });
  }

  const nextStatus = body.status;
  if (nextStatus !== "published" && nextStatus !== "draft") {
    return NextResponse.json({ error: "无效的项目状态" }, { status: 400 });
  }
  if (!existing || existing.deleted_at) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  if (existing.status !== nextStatus) {
    setProjectStatus(id, nextStatus);
    logAdmin(
      session,
      nextStatus === "published" ? "project.publish" : "project.unpublish",
      id,
      existing.title,
      getClientIp(req)
    );
    revalidateProject(id);
  }

  return NextResponse.json({ ok: true, status: nextStatus });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const permanent = req.nextUrl.searchParams.get("permanent") === "1";
  const row = findProjectMeta(id);
  if (!row) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  if (!permanent) {
    trashProject(id);
    logAdmin(
      session,
      "project.trash",
      id,
      `移入回收站：${row.title}`,
      getClientIp(req)
    );
    revalidateProject(id);
    return NextResponse.json({ ok: true, trashed: true });
  }

  purgeProjects([id]);
  logAdmin(
    session,
    "project.purge",
    id,
    `彻底删除项目及专属交付文件：${row.title}`,
    getClientIp(req),
    "warn"
  );
  revalidateProject(id);
  return NextResponse.json({ ok: true, purged: true });
}
