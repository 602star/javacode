import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth";
import { renderEmailHtml, renderTemplateVars } from "@/lib/mailer";
import { normalizeEmailTheme } from "@/lib/email-templates";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

function applyExtraSampleVars(text: string, siteUrl: string): string {
  const base = siteUrl.replace(/\/+$/, "") || "https://example.com";
  const nowStr = new Date().toLocaleString("zh-CN", { hour12: false });
  const extras: Record<string, string> = {
    "{{resetUrl}}": `${base}/reset-password?token=demo_reset_token_preview`,
    "{{expireMinutes}}": "30",
    "{{code}}": "CN-DEMO-8888",
    "{{deliverySummary}}": "- 站内直链包：springboot-mall-v2.zip\n- 夸克网盘：https://pan.example.com/s/demo（提取码：ab12）",
    "{{redeemUrl}}": `${base}/account`,
    "{{bundleTitle}}": "Java 全栈毕设精选 3 合 1 套餐",
    "{{projectCount}}": "3",
    "{{statusLabel}}": "已解决",
    "{{adminNote}}": "已为您补充最新网盘链接并重置下载次数，请重新下载体验。",
    "{{detail}}": "已延期 30 天并重置下载次数",
    "{{version}}": "v2.1.0",
    "{{changelog}}": "- 修复登录态刷新偶发失效问题\n- 补充 Docker Compose 一键启动脚本",
    "{{severity}}": "CRITICAL",
    "{{ruleName}}": "Node 进程 RSS 内存偏高",
    "{{summary}}": "最近 5 分钟 Node RSS 均值达 812 MiB，超过阈值 768 MiB",
    "{{metricValue}}": "812 MiB",
    "{{threshold}}": "768 MiB",
    "{{time}}": nowStr,
    "{{brokenCount}}": "2",
    "{{checkedCount}}": "36",
    "{{brokenList}}": "- 校园二手交易平台(夸克网盘): HTTP 404\n- 智慧医院预约系统(在线演示): 连接超时",
    "{{issueType}}": "网盘链接失效",
    "{{contact}}": "buyer@example.com (ID 108)",
    "{{reason}}": "更换电脑重新部署，下载次数已用完申请重置",
  };
  let out = text;
  for (const [k, v] of Object.entries(extras)) {
    out = out.replaceAll(k, v);
  }
  return out;
}

/** 实时渲染邮件 HTML 预览（支持 5 套皮肤、全量系统/告警变量代入与退订底栏预览） */
export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  let body: {
    subject?: string;
    body?: string;
    theme?: string;
    projectTitle?: string;
    email?: string;
    nickname?: string;
    includeUnsubscribe?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const settings = getSettings();
  const siteName = settings.site_name || "源仓";
  const siteUrl = settings.site_url || "https://example.com";
  const theme = normalizeEmailTheme(body.theme, "brand");

  const vars = {
    siteName,
    siteUrl,
    projectTitle: body.projectTitle || "SpringBoot 全栈示例项目",
    email: body.email || "demo@example.com",
    nickname: body.nickname || "示例同学",
  };

  const renderedSubject = applyExtraSampleVars(
    renderTemplateVars(String(body.subject || "（未填写主题）"), vars),
    siteUrl
  );
  const renderedText = applyExtraSampleVars(
    renderTemplateVars(String(body.body || "（未填写正文内容）"), vars),
    siteUrl
  );
  const html = renderEmailHtml(renderedSubject, renderedText, {
    siteName,
    theme,
    unsubscribeUrl: body.includeUnsubscribe
      ? `${siteUrl.replace(/\/+$/, "")}/unsubscribe?email=demo%40example.com&token=preview`
      : undefined,
  });

  return NextResponse.json({
    subject: renderedSubject,
    text: renderedText,
    theme,
    html,
  });
}
