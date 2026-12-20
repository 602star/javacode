import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireSuper } from "@/lib/auth";
import { getSettings, updateSettings } from "@/lib/settings";
import { SETTING_DEFAULTS } from "@/lib/site-defaults";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import {
  getSamplingIntervalSec,
  reloadObservabilityCollectorSchedule,
  syncHighFreqGuard,
} from "@/lib/observability/collector";
import {
  ADMIN_GATE_COOKIE,
  adminGateCookieOptions,
  normalizeAdminSafePath,
  signAdminGateCookie,
} from "@/lib/admin-gate";
import { isSecureRequest } from "@/lib/cookie-secure";

// 不应回传给前端的敏感字段：返回占位符，表示"已设置"但不泄露内容
const SECRET_KEYS = ["smtp_pass", "issue_api_secret", "bark_device_key"] as const;
const SECRET_PLACEHOLDER = "__SET__";

function invalidRetention(patch: Record<string, unknown>) {
  return Object.entries(patch).some(([key, value]) =>
    /^obs_(access|errors|visits|minute|hour|day)_days$/.test(key) &&
    (!/^\d+$/.test(String(value)) || Number(value) < 1 || Number(value) > 365)
  );
}

function maskSecrets(s: Record<string, string>): Record<string, string> {
  const out = { ...s };
  for (const k of SECRET_KEYS) {
    if (out[k]) out[k] = SECRET_PLACEHOLDER;
  }
  return out;
}

export async function GET(req: NextRequest) {
  // 设置含 SMTP 主机、发件账号、通知邮箱等敏感信息，仅超管可读
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  if (req.nextUrl.searchParams.get("export") === "json") {
    const raw = getSettings();
    const safeSettings: Record<string, string> = {};
    for (const key of Object.keys(SETTING_DEFAULTS)) {
      safeSettings[key] = (SECRET_KEYS as readonly string[]).includes(key)
        ? ""
        : (raw[key] ?? SETTING_DEFAULTS[key] ?? "");
    }
    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      redactedKeys: [...SECRET_KEYS],
      settings: safeSettings,
    };
    const dateStr = new Date().toISOString().slice(0, 10);
    logAdmin(
      guard.session,
      "settings.export",
      null,
      `导出脱敏站点配置 JSON（${Object.keys(safeSettings).length} 项）`,
      getClientIp(req)
    );
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="site-settings-${dateStr}.json"`,
      },
    });
  }

  return NextResponse.json({ settings: maskSecrets(getSettings()) });
}

/** 导入站点配置 JSON（白名单字段，自动跳过脱敏/留空的敏感密钥以免误覆盖） */
export async function POST(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON 格式错误" }, { status: 400 });
  }

  const source =
    body &&
    typeof body.settings === "object" &&
    body.settings !== null &&
    !Array.isArray(body.settings)
      ? (body.settings as Record<string, unknown>)
      : body;

  const allowedKeys = new Set(Object.keys(SETTING_DEFAULTS));
  const secretSet = new Set<string>(SECRET_KEYS);
  const patch: Record<string, string> = {};
  let skippedSecrets = 0;

  for (const [k, v] of Object.entries(source)) {
    if (!allowedKeys.has(k)) continue;
    const str = v === null || v === undefined ? "" : String(v);
    if (secretSet.has(k) && (str.trim() === "" || str === SECRET_PLACEHOLDER)) {
      skippedSecrets++;
      continue;
    }
    patch[k] = str;
  }

  if (invalidRetention(patch)) {
    return NextResponse.json({error:"访问数据保留天数须为 1～365 的整数"},{status:400});
  }
  const n = updateSettings(patch);
  if (n === 0) {
    return NextResponse.json(
      { error: "未在导入文件中发现有效的站点设置字段" },
      { status: 400 }
    );
  }
  if ("obs_sampling_interval_sec" in patch) {
    syncHighFreqGuard(getSamplingIntervalSec());
    reloadObservabilityCollectorSchedule();
  }

  revalidatePath("/", "layout");
  revalidatePath("/sitemap.xml");
  revalidatePath("/robots.txt");

  logAdmin(
    session,
    "settings.import",
    null,
    `导入站点配置 JSON（更新 ${n} 项，跳过 ${skippedSecrets} 项脱敏密钥）`,
    getClientIp(req)
  );
  return NextResponse.json({
    ok: true,
    updated: n,
    skippedSecrets,
    settings: maskSecrets(getSettings()),
  });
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

  if (invalidRetention(patch)) {
    return NextResponse.json({error:"访问数据保留天数须为 1～365 的整数"},{status:400});
  }
  const n = updateSettings(patch);
  if (n === 0) {
    return NextResponse.json({ error: "没有可更新的设置项" }, { status: 400 });
  }
  if ("obs_sampling_interval_sec" in patch) {
    syncHighFreqGuard(getSamplingIntervalSec());
    reloadObservabilityCollectorSchedule();
  }

  // 站点设置影响 Header/Footer/sitemap/robots 等被 ISR 缓存的壳，主动失效。
  revalidatePath("/", "layout");
  revalidatePath("/sitemap.xml");
  revalidatePath("/robots.txt");

  logAdmin(session, "settings.update", null, `更新 ${n} 项`, getClientIp(req));
  const res = NextResponse.json({
    ok: true,
    updated: n,
    settings: maskSecrets(getSettings()),
  });
  // 若超管刚刚设置了新的后台安全入口，自动为当前浏览器签发新入口 Cookie，防止把自己锁在门外
  if ("admin_safe_path" in patch) {
    const normalized = normalizeAdminSafePath(patch.admin_safe_path);
    if (normalized) {
      res.cookies.set(
        ADMIN_GATE_COOKIE,
        signAdminGateCookie(normalized),
        adminGateCookieOptions(isSecureRequest(req))
      );
    }
  }
  return res;
}
