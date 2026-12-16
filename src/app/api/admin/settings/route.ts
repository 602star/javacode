import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireSuper } from "@/lib/auth";
import { getSettings, updateSettings } from "@/lib/settings";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

// 不应回传给前端的敏感字段：返回占位符，表示"已设置"但不泄露内容
const SECRET_KEYS = ["smtp_pass", "issue_api_secret", "bark_device_key"] as const;
const SECRET_PLACEHOLDER = "__SET__";

function maskSecrets(s: Record<string, string>): Record<string, string> {
  const out = { ...s };
  for (const k of SECRET_KEYS) {
    if (out[k]) out[k] = SECRET_PLACEHOLDER;
  }
  return out;
}

export async function GET() {
  // 设置含 SMTP 主机、发件账号、通知邮箱等敏感信息，仅超管可读
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  return NextResponse.json({ settings: maskSecrets(getSettings()) });
}

/** 设置含 SMTP 密码、通知邮箱等，写入限超管 */
export async function PUT(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  // 占位符说明前端未修改该密钥，直接剔除以免把占位符写进库
  const patch = { ...body };
  for (const k of SECRET_KEYS) {
    if (patch[k] === SECRET_PLACEHOLDER) delete patch[k];
  }

  const n = updateSettings(patch);
  if (n === 0) {
    return NextResponse.json({ error: "没有可更新的设置项" }, { status: 400 });
  }

  // 站点设置影响 Header/Footer/sitemap/robots 等被 ISR 缓存的壳，主动失效。
  revalidatePath("/", "layout");
  revalidatePath("/sitemap.xml");
  revalidatePath("/robots.txt");

  logAdmin(session, "settings.update", null, `更新 ${n} 项`, getClientIp(req));
  return NextResponse.json({
    ok: true,
    updated: n,
    settings: maskSecrets(getSettings()),
  });
}
