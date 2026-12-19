import { getObsDb } from "@/lib/obs-db";
import { OBS_CONFIG } from "./config";

/**
 * 有界异步批量日志写入器（借鉴 Sub2API OpsSystemLogSink，设计基线 4.2）。
 *
 * - 只承接重要系统日志（warn/error/fatal 或显式标记 persist 的事件）；
 * - 队列满时按有界策略丢弃最旧条目并累加 droppedTotal，绝不阻塞业务请求；
 * - 写入失败累加 writeFailuresTotal 并退避，供自监控与告警评估使用。
 */

export type SystemLogEntry = {
  created_at: string;
  service: string;
  instance_id: string;
  level: string;
  component: string;
  event_type: string | null;
  request_id: string | null;
  message: string;
  error_json: string | null;
  extra_json: string;
};

export type LogSinkStats = {
  queueDepth: number;
  queueCapacity: number;
  enqueuedTotal: number;
  writtenTotal: number;
  droppedTotal: number;
  writeFailuresTotal: number;
  lastFlushAt: string | null;
  lastError: string | null;
};

class BoundedLogSink {
  private queue: SystemLogEntry[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing = false;
  private backoffUntil = 0;

  public enqueuedTotal = 0;
  public writtenTotal = 0;
  public droppedTotal = 0;
  public writeFailuresTotal = 0;
  public lastFlushAt: string | null = null;
  public lastError: string | null = null;

  public enqueue(entry: SystemLogEntry): void {
    this.enqueuedTotal += 1;
    if (this.queue.length >= OBS_CONFIG.logSink.queueCapacity) {
      // 丢弃最旧一条，保留最新错误现场
      this.queue.shift();
      this.droppedTotal += 1;
    }
    this.queue.push(entry);
    this.ensureTimer();

    if (this.queue.length >= OBS_CONFIG.logSink.batchSize) {
      queueMicrotask(() => this.flush());
    }
  }

  private ensureTimer(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.flush();
    }, OBS_CONFIG.logSink.flushIntervalMs);
    if (typeof this.timer.unref === "function") {
      this.timer.unref();
    }
  }

  public flush(force = false): void {
    if (this.flushing || this.queue.length === 0) return;
    if (!force && Date.now() < this.backoffUntil) return;

    this.flushing = true;
    const batch = this.queue.splice(0, OBS_CONFIG.logSink.batchSize);
    try {
      const db = getObsDb();
      const stmt = db.prepare(`
        INSERT INTO obs_system_logs (
          created_at, service, instance_id, level, component,
          event_type, request_id, message, error_json, extra_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const tx = db.transaction((rows: SystemLogEntry[]) => {
        for (const r of rows) {
          stmt.run(
            r.created_at,
            r.service,
            r.instance_id,
            r.level,
            r.component,
            r.event_type,
            r.request_id,
            r.message,
            r.error_json,
            r.extra_json
          );
        }
      });
      tx(batch);
      this.writtenTotal += batch.length;
      this.lastFlushAt = new Date().toISOString();
      this.lastError = null;
      this.backoffUntil = 0;
    } catch (err) {
      this.writeFailuresTotal += 1;
      this.lastError = err instanceof Error ? err.message : String(err);
      // 简单退避 5 秒；若队列仍有空间则放回重试，否则计为丢弃
      this.backoffUntil = Date.now() + 5000;
      const space = OBS_CONFIG.logSink.queueCapacity - this.queue.length;
      if (space >= batch.length) {
        this.queue.unshift(...batch);
      } else {
        this.droppedTotal += batch.length;
      }
    } finally {
      this.flushing = false;
    }
  }

  public shutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.flush(true);
  }

  public getStats(): LogSinkStats {
    return {
      queueDepth: this.queue.length,
      queueCapacity: OBS_CONFIG.logSink.queueCapacity,
      enqueuedTotal: this.enqueuedTotal,
      writtenTotal: this.writtenTotal,
      droppedTotal: this.droppedTotal,
      writeFailuresTotal: this.writeFailuresTotal,
      lastFlushAt: this.lastFlushAt,
      lastError: this.lastError,
    };
  }
}

const g = globalThis as unknown as { __obsLogSink?: BoundedLogSink };
if (!g.__obsLogSink) {
  g.__obsLogSink = new BoundedLogSink();
}

export const logSink = g.__obsLogSink;
