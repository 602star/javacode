import { OBS_CONFIG } from "./config";
import { logSink } from "./log-sink";
import { redactString, redactValue, serializeError } from "./redact";

/**
 * 统一结构化日志生产端（Pino 兼容 NDJSON 格式输出到 stdout/stderr）。
 *
 * - 所有时间统一 UTC ISO 8601；
 * - 所有 extra / error 在输出与落库前均经过深层脱敏；
 * - warn / error / fatal（或 persist: true）自动进入有界异步队列写入 obs_system_logs。
 */

export type StructuredLogLevel = "debug" | "info" | "warn" | "error" | "fatal";

export type LogOptions = {
  component: string;
  eventType?: string;
  requestId?: string | null;
  error?: unknown;
  extra?: Record<string, unknown>;
  /** 默认仅 warn/error/fatal 入库索引；传 true 可显式落库 info 重要事件 */
  persist?: boolean;
};

const LEVEL_RANK: Record<StructuredLogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  fatal: 50,
};

function getMinLevel(): StructuredLogLevel {
  const env = (process.env.LOG_LEVEL || "").toLowerCase();
  if (env in LEVEL_RANK) return env as StructuredLogLevel;
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

function emit(level: StructuredLogLevel, message: string, opts: LogOptions): void {
  if (LEVEL_RANK[level] < LEVEL_RANK[getMinLevel()]) return;

  const timestamp = new Date().toISOString();
  const safeMessage = redactString(message, 1000);
  const safeError = opts.error !== undefined ? serializeError(opts.error) : undefined;
  const safeExtra = opts.extra
    ? (redactValue(opts.extra) as Record<string, unknown>)
    : undefined;

  const record: Record<string, unknown> = {
    timestamp,
    level,
    service: OBS_CONFIG.service,
    environment: OBS_CONFIG.environment,
    instanceId: OBS_CONFIG.instanceId,
    component: opts.component,
    ...(opts.eventType ? { eventType: opts.eventType } : {}),
    ...(opts.requestId ? { requestId: opts.requestId } : {}),
    message: safeMessage,
    ...(safeError ? { error: safeError } : {}),
    ...(safeExtra ? { extra: safeExtra } : {}),
  };

  const line = JSON.stringify(record) + "\n";
  if (level === "error" || level === "fatal") {
    process.stderr.write(line);
  } else {
    process.stdout.write(line);
  }

  const shouldPersist =
    opts.persist === true || level === "warn" || level === "error" || level === "fatal";

  if (shouldPersist) {
    logSink.enqueue({
      created_at: timestamp,
      service: OBS_CONFIG.service,
      instance_id: OBS_CONFIG.instanceId,
      level,
      component: opts.component,
      event_type: opts.eventType ?? null,
      request_id: opts.requestId ?? null,
      message: safeMessage,
      error_json: safeError ? JSON.stringify(safeError) : null,
      extra_json: safeExtra ? JSON.stringify(safeExtra) : "{}",
    });
  }
}

export const logger = {
  debug: (message: string, opts: LogOptions) => emit("debug", message, opts),
  info: (message: string, opts: LogOptions) => emit("info", message, opts),
  warn: (message: string, opts: LogOptions) => emit("warn", message, opts),
  error: (message: string, opts: LogOptions) => emit("error", message, opts),
  fatal: (message: string, opts: LogOptions) => emit("fatal", message, opts),
};
