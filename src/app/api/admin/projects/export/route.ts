import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth";
import { exportProjectPackage } from "@/lib/project-export";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { getSetting } from "@/lib/settings";

export async function GET(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  // ids=1,2,3 导出指定项目；省略则导出全部
  const idsParam = req.nextUrl.searchParams.get("ids") || "";
  const ids = idsParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  let siteName = "";
  let baseUrl = "";
  try {
    siteName = getSetting("site_name");
  } catch {
    siteName = "";
  }
  try {
    baseUrl = req.nextUrl.origin;
  } catch {
    baseUrl = "";
  }

  const pkg = exportProjectPackage({ ids, siteName, baseUrl });

  logAdmin(
    session,
    "project.export",
    ids.length > 0 ? ids.join(",") : "all",
    `导出 ${pkg.projects.length} 个项目`,
    getClientIp(req)
  );

  const filename = `projects-${new Date().toISOString().slice(0, 10)}.json`;

  return new NextResponse(JSON.stringify(pkg, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}