import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import fs from "node:fs";
import path from "node:path";
import { requireOperator } from "@/lib/auth";
import { importProjectPackage } from "@/lib/project-import";
import { validateProjectPackage } from "@/lib/project-package";
import { readProjectZip } from "@/lib/project-zip";
import { IMPORT_TMP_DIR } from "@/lib/media";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

// 前端先用 /api/admin/media-upload/chunk (kind=package) 分片上传 zip，拿到 token 后调用本接口：
//   { token, dryRun: true }  只校验并返回预览
//   { token }                解压媒体文件到站内并导入项目，完成后删除临时 zip
export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: { token?: unknown; dryRun?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }
  const token = String(body.token ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!token) return NextResponse.json({ error: "缺少 token" }, { status: 400 });
  const file = path.join(IMPORT_TMP_DIR, `${token}.zip`);
  if (!fs.existsSync(/*turbopackIgnore: true*/ file)) {
    return NextResponse.json({ error: "上传的导入包已失效，请重新上传" }, { status: 404 });
  }
  const dryRun = Boolean(body.dryRun);

  try {
    const scan = await readProjectZip(file, { extract: !dryRun });
    if (scan.json === undefined) {
      return NextResponse.json({ error: "zip 中缺少 projects.json" }, { status: 400 });
    }

    if (dryRun) {
      const result = validateProjectPackage(scan.json);
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, valid: false, issues: result.issues },
          { status: 400 }
        );
      }
      return NextResponse.json({
        ok: true,
        valid: true,
        projectCount: result.data.projects.length,
        categories: result.data.categories,
        tags: result.data.tags,
        issues: result.issues,
        mediaCount: scan.media.length,
        mediaBytes: scan.media.reduce((a, m) => a + m.size, 0),
      });
    }

    const report = importProjectPackage(scan.json);
    if (report.error) {
      return NextResponse.json(report, { status: 400 });
    }
    logAdmin(
      session,
      "project.import",
      "zip",
      `导入 ${report.created} 个项目，媒体 ${scan.extracted} 个${report.failed > 0 ? `，失败 ${report.failed}` : ""}`,
      getClientIp(req)
    );
    revalidatePath("/");
    revalidatePath("/sitemap.xml");
    try {
      fs.rmSync(/*turbopackIgnore: true*/ file, { force: true });
    } catch {
      // ignore
    }
    return NextResponse.json({ ...report, mediaExtracted: scan.extracted, mediaSkipped: scan.skipped });
  } catch (e) {
    return NextResponse.json(
      { error: `解析 zip 失败：${e instanceof Error ? e.message : "未知错误"}` },
      { status: 400 }
    );
  }
}

/** 取消导入时删除临时 zip */
export async function DELETE(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const token = (req.nextUrl.searchParams.get("token") ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (token) {
    try {
      fs.rmSync(/*turbopackIgnore: true*/ path.join(IMPORT_TMP_DIR, `${token}.zip`), { force: true });
    } catch {
      // ignore
    }
  }
  return NextResponse.json({ ok: true });
}
