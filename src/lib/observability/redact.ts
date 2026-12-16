/**
 * 日志与上下文深层脱敏 + 安全错误序列化（设计基线 4.1 / 12.2）。
 *
 * 规则：
 * - 命中敏感键名（password/token/secret/cookie/authorization/bark/smtp_pass/key 等）一律替换为 [REDACTED]；
 * - 字符串中的敏感 QueryString 参数（token=/password=/key=/code= 等）与 Bearer Token 自动脱敏；
 * - 限制递归深度与字符串长度，防止超大对象或循环引用拖垮进程。
 */

const SENSITIVE_KEY_RE =
  /(pass(word|wd)?|secret|token|authorization|cookie|set-cookie|api[_-]?key|device[_-]?key|bark[_-]?key|smtp[_-]?pass|credential|private[_-]?key|jwt|otp|session)/i;

const SENSITIVE_QS_RE =
  /([?&](?:token|access_token|password|passwd|pwd|secret|key|device_key|api_key|authorization|code)=)([^&#\s]+)/gi;

const BEARER_RE = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi;
const DOWNLOAD_TOKEN_PATH_RE = /(\/api\/download\/)[a-f0-9]{24,}/gi;

const REDACTED = "[REDACTED]";
const MAX_DEPTH = 6;
const MAX_STR_LEN = 2000;
const MAX_ARRAY_LEN = 50;

export function redactString(input: string, maxLen = MAX_STR_LEN): string {
  let out = input.replace(SENSITIVE_QS_RE, `$1${REDACTED}`);
  out = out.replace(BEARER_RE, `$1${REDACTED}`);
  out = out.replace(DOWNLOAD_TOKEN_PATH_RE, `$1${REDACTED}`);
  if (out.length > maxLen) {
    return `${out.slice(0, maxLen)}…(truncated)`;
  }
  return out;
}

export function redactValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>()
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return serializeError(value);

  if (typeof value !== "object") return String(value);
  if (depth >= MAX_DEPTH) return "[MAX_DEPTH]";
  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);

  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_LEN).map((v) => redactValue(v, depth + 1, seen));
    if (value.length > MAX_ARRAY_LEN) {
      sliced.push(`…(+${value.length - MAX_ARRAY_LEN} items)`);
    }
    return sliced;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = REDACTED;
    } else {
      out[k] = redactValue(v, depth + 1, seen);
    }
  }
  return out;
}

export type SafeErrorObject = {
  name: string;
  message: string;
  code?: string;
  stack?: string;
};

export function serializeError(err: unknown): SafeErrorObject {
  if (err instanceof Error) {
    const code =
      typeof (err as { code?: unknown }).code === "string" ||
      typeof (err as { code?: unknown }).code === "number"
        ? String((err as { code?: unknown }).code)
        : undefined;
    return {
      name: err.name || "Error",
      message: redactString(err.message || "", 1000),
      ...(code ? { code } : {}),
      ...(err.stack
        ? {
            stack: redactString(
              err.stack.split("\n").slice(0, 12).join("\n"),
              1800
            ),
          }
        : {}),
    };
  }
  return {
    name: "UnknownError",
    message: redactString(String(err), 1000),
  };
}

/**
 * CSV 公式注入防护（设计基线 4.5）：
 * 单元格以 =, +, -, @, \t, \r 开头时前置单引号，再做双引号转义。
 */
export function safeCsvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
