import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireOperator } from "@/lib/auth";
import { importProjectPackage } from "@/lib/project-import";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

// POST body 有两种形态：
//   1. { package: <导入包对象> }          —— 前端解析文件后直接传对象
//   2. <导入包对象本身>                    —— 直接提交 JSON
// dryRun: true 时只校验不写库，用于"预检"
export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const dryRun =
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    Boolean((body as Record<string, unknown>).dryRun);

  const raw =
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    "package" in (body as Record<string, unknown>)
      ? (body as Record<string, unknown>).package
      : body;

  if (dryRun) {
    // 预检：只做校验，不落库
    const { validateProjectPackage } = await import("@/lib/project-package");
    const result = validateProjectPackage(raw);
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
    });
  }

  const report = importProjectPackage(raw);

  if (report.error) {
    return NextResponse.json(report, { status: 400 });
  }

  logAdmin(
    session,
    "project.import",
    "batch",
    `导入 ${report.created} 个项目${report.failed > 0 ? `，失败 ${report.failed}` : ""}`,
    getClientIp(req)
  );

  // 导入后刷新首页与 sitemap（可能补建了分类 / 标签）
  revalidatePath("/");
  revalidatePath("/sitemap.xml");

  return NextResponse.json(report);
}