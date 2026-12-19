import { randomBytes } from "node:crypto";
import { getObsDb } from "@/lib/obs-db";
import { OBS_CONFIG } from "./config";
import { logger } from "./logger";

/**
 * 采集与后台任务心跳状态机 + 统一 runJob 包装器（设计基线 6.2 / 6.3 / 11.1）。
 *
 * 状态判定严格遵循优先级：timeout > failed > stale > running > healthy > unknown
 * - 绝不把“最近一次失败但之前成功过”误判为 healthy；
 * - 同时分别保留 lastSuccessAt 与 lastFailureAt，并在 obs_task_runs 记录执行历史。
 */

export type HeartbeatDisplayStatus =
  | "timeout"
  | "failed"
  | "stale"
  | "running"
  | "healthy"
  | "unknown";

export type JobHeartbeatRow = {
  job_key: string;
  instance_id: string;
  last_status: string;
  last_started_at: string | null;
  last_finished_at: string | null;
  last_success_at: string | null;
  last_failure_at: string | null;
  failure_streak: number;
  expected_interval_sec: number;
  max_runtime_sec: number;
  last_duration_ms: number | null;
  last_error_code: string | null;
  last_error_message: string | null;
  updated_at: string;
};

export type EvaluatedHeartbeat = JobHeartbeatRow & {
  displayStatus: HeartbeatDisplayStatus;
  isStale: boolean;
  staleSeconds: number | null;
};

export function evaluateHeartbeatStatus(
  row: JobHeartbeatRow,
  nowMs = Date.now()
): { displayStatus: HeartbeatDisplayStatus; isStale: boolean; staleSeconds: number | null } {
  const startedMs = row.last_started_at ? Date.parse(row.last_started_at) : NaN;
  const finishedMs = row.last_finished_at ? Date.parse(row.last_finished_at) : NaN;
  const successMs = row.last_success_at ? Date.parse(row.last_success_at) : NaN;

  const maxRuntimeMs = Math.max(row.max_runtime_sec, 5) * 1000;
  // 容忍 2.5 倍周期未更新才标记 stale
  const staleThresholdMs = Math.max(row.expected_interval_sec * 2.5, 90) * 1000;

  const isRunning =
    row.last_status === "running" &&
    Number.isFinite(startedMs) &&
    (!Number.isFinite(finishedMs) || startedMs > finishedMs);

  const lastEffectiveMs = Number.isFinite(successMs)
    ? successMs
    : Number.isFinite(finishedMs)
      ? finishedMs
      : startedMs;
  const ageMs = Number.isFinite(lastEffectiveMs) ? Math.max(0, nowMs - lastEffectiveMs) : null;
  const isStale = ageMs !== null && ageMs > staleThresholdMs;
  const staleSeconds = ageMs !== null ? Math.round(ageMs / 1000) : null;

  // 优先级：timeout > failed > stale > running > healthy > unknown
  if (isRunning && nowMs - startedMs > maxRuntimeMs) {
    return { displayStatus: "timeout", isStale, staleSeconds };
  }
  if (row.last_status === "timeout") {
    return { displayStatus: "timeout", isStale, staleSeconds };
  }
  if (row.last_status === "failed") {
    return { displayStatus: "failed", isStale, staleSeconds };
  }
  if (isStale) {
    return { displayStatus: "stale", isStale: true, staleSeconds };
  }
  if (isRunning) {
    return { displayStatus: "running", isStale: false, staleSeconds };
  }
  if (row.last_status === "healthy" || row.last_status === "success") {
    return { displayStatus: "healthy", isStale: false, staleSeconds };
  }
  return { displayStatus: "unknown", isStale: false, staleSeconds };
}

const runningLocks = new Set<string>();

/**
 * 统一包装定时/后台任务：
 * - 非重叠执行（防止卡死叠加）；
 * - 总截止时间保护（Promise.race 超时中断）；
 * - 写入 obs_job_heartbeats 与 obs_task_runs。
 */
export async function runJob(
  opts: {
    jobKey: string;
    expectedIntervalSec: number;
    maxRuntimeSec?: number;
    recordRunLog?: boolean;
    requestId?: string | null;
  },
  fn: () => Promise<string | void> | string | void
): Promise<{ ok: boolean; durationMs: number; detail?: string; error?: string }> {
  const { jobKey, expectedIntervalSec, maxRuntimeSec = 30, recordRunLog = true } = opts;

  if (runningLocks.has(jobKey)) {
    return { ok: false, durationMs: 0, error: "SKIPPED_OVERLAP" };
  }

  runningLocks.add(jobKey);
  const runId = `run_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`;
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();

  try {
    const db = getObsDb();
    db.prepare(`
      INSERT INTO obs_job_heartbeats (
        job_key, instance_id, last_status, last_started_at,
        expected_interval_sec, max_runtime_sec, updated_at
      ) VALUES (?, ?, 'running', ?, ?, ?, ?)
      ON CONFLICT(job_key, instance_id) DO UPDATE SET
        last_status = 'running',
        last_started_at = excluded.last_started_at,
        expected_interval_sec = excluded.expected_interval_sec,
        max_runtime_sec = excluded.max_runtime_sec,
        updated_at = excluded.updated_at
    `).run(jobKey, OBS_CONFIG.instanceId, startedAt, expectedIntervalSec, maxRuntimeSec, startedAt);

    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        const err = new Error(`Job ${jobKey} exceeded maxRuntimeSec (${maxRuntimeSec}s)`);
        (err as { code?: string }).code = "JOB_TIMEOUT";
        reject(err);
      }, maxRuntimeSec * 1000);
    });

    let detail: string | undefined;
    try {
      const res = await Promise.race([Promise.resolve().then(() => fn()), timeoutPromise]);
      if (typeof res === "string") detail = res;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }

    const durationMs = Date.now() - startedMs;
    const finishedAt = new Date().toISOString();

    db.prepare(`
      UPDATE obs_job_heartbeats
      SET last_status = 'healthy',
          last_finished_at = ?,
          last_success_at = ?,
          failure_streak = 0,
          last_duration_ms = ?,
          last_error_code = NULL,
          last_error_message = NULL,
          updated_at = ?
      WHERE job_key = ? AND instance_id = ?
    `).run(finishedAt, finishedAt, durationMs, finishedAt, jobKey, OBS_CONFIG.instanceId);

    if (recordRunLog) {
      db.prepare(`
        INSERT INTO obs_task_runs (
          run_id, job_key, instance_id, started_at, finished_at,
          attempt, status, duration_ms, detail, request_id
        ) VALUES (?, ?, ?, ?, ?, 1, 'success', ?, ?, ?)
      `).run(
        runId,
        jobKey,
        OBS_CONFIG.instanceId,
        startedAt,
        finishedAt,
        durationMs,
        detail ? detail.slice(0, 500) : null,
        opts.requestId ?? null
      );
    }

    return { ok: true, durationMs, detail };
  } catch (err) {
    const durationMs = Date.now() - startedMs;
    const finishedAt = new Date().toISOString();
    const errorCode =
      (err as { code?: string })?.code === "JOB_TIMEOUT"
        ? "JOB_TIMEOUT"
        : (err as { code?: string })?.code || "JOB_ERROR";
    const errorMsg = err instanceof Error ? err.message : String(err);
    const status = errorCode === "JOB_TIMEOUT" ? "timeout" : "failed";

    try {
      const db = getObsDb();
      db.prepare(`
        UPDATE obs_job_heartbeats
        SET last_status = ?,
            last_finished_at = ?,
            last_failure_at = ?,
            failure_streak = failure_streak + 1,
            last_duration_ms = ?,
            last_error_code = ?,
            last_error_message = ?,
            updated_at = ?
        WHERE job_key = ? AND instance_id = ?
      `).run(
        status,
        finishedAt,
        finishedAt,
        durationMs,
        errorCode,
        errorMsg.slice(0, 500),
        finishedAt,
        jobKey,
        OBS_CONFIG.instanceId
      );

      db.prepare(`
        INSERT INTO obs_task_runs (
          run_id, job_key, instance_id, started_at, finished_at,
          attempt, status, duration_ms, error_code, detail, request_id
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
      `).run(
        runId,
        jobKey,
        OBS_CONFIG.instanceId,
        startedAt,
        finishedAt,
        status,
        durationMs,
        errorCode,
        errorMsg.slice(0, 500),
        opts.requestId ?? null
      );
    } catch {
      // ignore db secondary failure
    }

    logger.error(`后台任务失败: ${jobKey}`, {
      component: "job-runner",
      eventType: `job.${status}`,
      requestId: opts.requestId,
      error: err,
      extra: { jobKey, durationMs },
    });

    return { ok: false, durationMs, error: errorMsg };
  } finally {
    runningLocks.delete(jobKey);
  }
}

export function listHeartbeats(): EvaluatedHeartbeat[] {
  try {
    const rows = getObsDb()
      .prepare(
        `SELECT * FROM obs_job_heartbeats ORDER BY updated_at DESC`
      )
      .all() as JobHeartbeatRow[];
    const nowMs = Date.now();
    return rows.map((r) => ({
      ...r,
      ...evaluateHeartbeatStatus(r, nowMs),
    }));
  } catch {
    return [];
  }
}
