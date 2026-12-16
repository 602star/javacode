import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth";
import { checkAllPublishedProjectLinks } from "@/lib/link-checker";
import { sendBarkNotification } from "@/lib/observability/bark";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

/** 一键巡检全部已发布项目的交付外链与在线演示地址 */
export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const report = await checkAllPublishedProjectLinks();

  if (report.failed.length > 0) {
    const summary = report.failed
      .slice(0, 5)
      .map((f) => `${f.projectTitle}(${f.label}): ${f.reason}`)
      .join("；");
    void sendBarkNotification({
      eventKind: "firing",
      title: `外链巡检发现 ${report.failed.length} 条异常`,
      body: summary,
      group: "codenice-links",
    }).catch(() => {});
  }

  logAdmin(
    session,
    "project.check_links",
    `${report.total} 条`,
    `外链巡检完成：共 ${report.total} 条，异常 ${report.failed.length} 条`,
    getClientIp(req),
    report.failed.length > 0 ? "warn" : "info"
  );

  return NextResponse.json({ ok: true, ...report });
}
