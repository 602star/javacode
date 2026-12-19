import { getObsDb } from "@/lib/obs-db";
import { getSetting } from "@/lib/settings";
import { logger } from "./logger";

/**
 * Bark 服务端 HTTPS JSON POST 推送（设计基线 8.3 / 12.2）。
 *
 * 安全约束：
 * - 强制 HTTPS（本地开发若显式配置 ALLOW_INSECURE_BARK=1 才放行 HTTP）；
 * - 禁止重定向（redirect: 'manual'），校验合法 URL，避免 SSRF；
 * - device_key 仅从服务端配置读取，绝不写入数据库、日志或 URL 查询串；
 * - 所有投递尝试与真实结果持久化到 obs_notification_deliveries。
 */

export type BarkSendInput = {
  eventId?: number | null;
  eventKind: "firing" | "resolved" | "test";
  title: string;
  body: string;
  group?: string;
  url?: string;
};

export type BarkSendResult = {
  ok: boolean;
  deliveryId: number | null;
  httpStatus: number | null;
  errorCode: string | null;
  message: string;
};

function getBarkConfig(): {
  enabled: boolean;
  baseUrl: string;
  deviceKey: string;
} {
  const enabled =
    process.env.BARK_ENABLED === "true" ||
    getSetting("bark_enabled") === "true";
  const baseUrl = (
    process.env.BARK_URL ||
    getSetting("bark_url") ||
    "https://api.day.app"
  )
    .trim()
    .replace(/\/+$/, "");
  const deviceKey = (
    process.env.BARK_DEVICE_KEY ||
    getSetting("bark_device_key") ||
    ""
  ).trim();
  return { enabled, baseUrl, deviceKey };
}

export function validateBarkBaseUrl(raw: string): { ok: true; endpoint: string } | { ok: false; error: string } {
  try {
    const u = new URL(raw);
    const allowHttp = process.env.ALLOW_INSECURE_BARK === "1";
    if (u.protocol !== "https:" && !(allowHttp && u.protocol === "http:")) {
      return { ok: false, error: "Bark 地址必须使用 HTTPS 协议" };
    }
    if (!u.hostname) {
      return { ok: false, error: "Bark 地址缺少主机名" };
    }
    // 禁止把 device_key 写在查询串里
    if (u.search) {
      return { ok: false, error: "Bark 服务地址不应包含查询参数" };
    }
    const cleanPath = u.pathname.replace(/\/+$/, "");
    const endpoint = cleanPath.endsWith("/push")
      ? `${u.origin}${cleanPath}`
      : `${u.origin}${cleanPath}/push`;
    return { ok: true, endpoint };
  } catch {
    return { ok: false, error: "Bark 服务地址格式无效" };
  }
}

export async function sendBarkNotification(
  input: BarkSendInput,
  opts?: { ignoreEnabledFlag?: boolean; maxAttempts?: number }
): Promise<BarkSendResult> {
  const cfg = getBarkConfig();
  const db = getObsDb();
  const nowIso = new Date().toISOString();

  if (!opts?.ignoreEnabledFlag && !cfg.enabled) {
    return {
      ok: false,
      deliveryId: null,
      httpStatus: null,
      errorCode: "BARK_DISABLED",
      message: "Bark 推送未启用",
    };
  }

  if (!cfg.deviceKey) {
    return {
      ok: false,
      deliveryId: null,
      httpStatus: null,
      errorCode: "BARK_KEY_MISSING",
      message: "未配置 Bark Device Key（请在站点设置或环境变量 BARK_DEVICE_KEY 中配置）",
    };
  }

  const urlCheck = validateBarkBaseUrl(cfg.baseUrl);
  if (!urlCheck.ok) {
    return {
      ok: false,
      deliveryId: null,
      httpStatus: null,
      errorCode: "BARK_INVALID_URL",
      message: urlCheck.error,
    };
  }

  const maxAttempts = Math.min(Math.max(opts?.maxAttempts ?? 3, 1), 3);

  // 先落库一条 pending 投递记录（outbox 语义）
  const inserted = db
    .prepare(
      `INSERT INTO obs_notification_deliveries (
        event_id, channel, event_kind, attempt, status, summary, created_at
      ) VALUES (?, 'bark', ?, 1, 'pending', ?, ?)`
    )
    .run(input.eventId ?? null, input.eventKind, `${input.title} - ${input.body}`.slice(0, 300), nowIso);
  const deliveryId = Number(inserted.lastInsertRowid);

  let lastHttpStatus: number | null = null;
  let lastErrorCode: string | null = null;
  let lastErrorMessage = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const payload: Record<string, string> = {
        device_key: cfg.deviceKey,
        title: input.title.slice(0, 120),
        body: input.body.slice(0, 800),
        group: input.group || "codenice-obs",
      };
      if (input.url && /^https?:\/\//i.test(input.url)) {
        payload.url = input.url;
      }

      const res = await fetch(urlCheck.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "manual",
        signal: controller.signal,
      });
      lastHttpStatus = res.status;

      if (res.status >= 300 && res.status < 400) {
        lastErrorCode = "REDIRECT_BLOCKED";
        lastErrorMessage = `Bark 服务端返回重定向 (${res.status})，已按安全策略拦截`;
      } else if (res.ok) {
        const sentAt = new Date().toISOString();
        db.prepare(
          `UPDATE obs_notification_deliveries
           SET status = 'sent', attempt = ?, http_status = ?, sent_at = ?,
               last_error_code = NULL, last_error_message = NULL
           WHERE id = ?`
        ).run(attempt, res.status, sentAt, deliveryId);

        return {
          ok: true,
          deliveryId,
          httpStatus: res.status,
          errorCode: null,
          message: `Bark 服务端已受理 (HTTP ${res.status})`,
        };
      } else {
        lastErrorCode = `HTTP_${res.status}`;
        let snippet = "";
        try {
          snippet = (await res.text()).slice(0, 160);
        } catch {
          // ignore
        }
        lastErrorMessage = `Bark 返回 HTTP ${res.status}${snippet ? `: ${snippet}` : ""}`;
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      lastErrorCode = isAbort ? "TIMEOUT" : "NETWORK_ERROR";
      lastErrorMessage = isAbort
        ? "请求 Bark 超时 (8s)"
        : err instanceof Error
          ? err.message
          : String(err);
    } finally {
      clearTimeout(timer);
    }

    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }

  db.prepare(
    `UPDATE obs_notification_deliveries
     SET status = 'failed', attempt = ?, http_status = ?,
         last_error_code = ?, last_error_message = ?
     WHERE id = ?`
  ).run(
    maxAttempts,
    lastHttpStatus,
    lastErrorCode,
    lastErrorMessage.slice(0, 300),
    deliveryId
  );

  logger.warn("Bark 告警推送失败", {
    component: "bark-notifier",
    eventType: "notification.failed",
    extra: {
      deliveryId,
      eventId: input.eventId ?? null,
      eventKind: input.eventKind,
      httpStatus: lastHttpStatus,
      errorCode: lastErrorCode,
    },
  });

  return {
    ok: false,
    deliveryId,
    httpStatus: lastHttpStatus,
    errorCode: lastErrorCode,
    message: lastErrorMessage || "Bark 推送失败",
  };
}
