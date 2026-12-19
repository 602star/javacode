import { getObsDb } from "@/lib/obs-db";
import { OBS_CONFIG } from "./config";

/**
 * HTTP 指标采集与固定桶直方图（设计基线 5.4 / 9.3）。
 *
 * - 内存按分钟聚合，定时刷盘到 obs_http_metric_buckets（禁止每请求写库）；
 * - 固定上界直方图支持多桶合并后准确估算 P50 / P95 / P99（绝不把分钟 P95 求平均）；
 * - 4xx / 5xx 错误请求按需写入 obs_http_error_events 供访问日志检索与 requestId 关联。
 */

const BOUNDS = OBS_CONFIG.histogramBoundsMs;
const BUCKET_LEN = BOUNDS.length + 1; // 最后一桶为 +Inf

type MemBucket = {
  bucketAt: string;
  routeTemplate: string;
  method: string;
  statusClass: string;
  requestCount: number;
  errorCount: number;
  durationSumMs: number;
  histogram: number[];
};

/** 把动态路径 ID 归一化为路由模板，控制指标基数（设计基线 5.4 / 14.1） */
export function normalizeRoute(pathname: string): string {
  const clean = pathname.split("?")[0] || "/";
  return clean
    .replace(/\/api\/download\/[^/]+/g, "/api/download/:token")
    .replace(/\/api\/admin\/(projects|admins|users|grants|redeem-codes|tags|categories)\/[^/]+/g, "/api/admin/$1/:id")
    .replace(/\/api\/admin\/ops\/alerts\/[^/]+/g, "/api/admin/ops/alerts/:id")
    .replace(/\/project\/[^/]+/g, "/project/:id")
    .replace(/\/admin\/users\/[^/]+/g, "/admin/users/:id")
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "/:uuid")
    .replace(/\/\d+(?=\/|$)/g, "/:id");
}

function minuteBucketIso(date = new Date()): string {
  const d = new Date(date);
  d.setUTCSeconds(0, 0);
  return d.toISOString();
}

function statusClassOf(status: number): string {
  if (status >= 500) return "5xx";
  if (status >= 400) return "4xx";
  if (status >= 300) return "3xx";
  if (status >= 200) return "2xx";
  return "other";
}

function histogramIndex(durationMs: number): number {
  for (let i = 0; i < BOUNDS.length; i++) {
    if (durationMs <= BOUNDS[i]) return i;
  }
  return BOUNDS.length;
}

/** 从合并后的直方图计算分位数（线性插值估算，样本为 0 时返回 null） */
export function computeQuantile(counts: number[], q: number): number | null {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const target = total * q;
  let cumulative = 0;
  for (let i = 0; i < counts.length; i++) {
    cumulative += counts[i];
    if (cumulative >= target) {
      if (i === 0) return Math.round((BOUNDS[0] * (target / Math.max(counts[0], 1))) * 10) / 10;
      if (i < BOUNDS.length) {
        const prevBound = BOUNDS[i - 1];
        const curBound = BOUNDS[i];
        const prevCum = cumulative - counts[i];
        const frac = (target - prevCum) / Math.max(counts[i], 1);
        return Math.round((prevBound + (curBound - prevBound) * frac) * 10) / 10;
      }
      return BOUNDS[BOUNDS.length - 1];
    }
  }
  return BOUNDS[BOUNDS.length - 1];
}

export function mergeHistograms(hists: number[][]): number[] {
  const out = new Array<number>(BUCKET_LEN).fill(0);
  for (const h of hists) {
    for (let i = 0; i < BUCKET_LEN; i++) {
      out[i] += Number(h[i] ?? 0);
    }
  }
  return out;
}

class HttpMetricsBuffer {
  private buckets = new Map<string, MemBucket>();

  public record(opts: {
    method: string;
    path: string;
    status: number;
    durationMs: number;
    requestId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    errorCode?: string | null;
    message?: string | null;
  }): void {
    // 排除健康探针自身
    if (
      opts.path.startsWith("/api/health") ||
      opts.path.startsWith("/api/livez") ||
      opts.path.startsWith("/api/readyz")
    ) {
      return;
    }

    const bucketAt = minuteBucketIso();
    const routeTemplate = normalizeRoute(opts.path);
    const method = opts.method.toUpperCase();
    const statusClass = statusClassOf(opts.status);
    const key = `${bucketAt}|${routeTemplate}|${method}|${statusClass}`;

    let b = this.buckets.get(key);
    if (!b) {
      b = {
        bucketAt,
        routeTemplate,
        method,
        statusClass,
        requestCount: 0,
        errorCount: 0,
        durationSumMs: 0,
        histogram: new Array<number>(BUCKET_LEN).fill(0),
      };
      this.buckets.set(key, b);
    }
    b.requestCount += 1;
    if (opts.status >= 500) b.errorCount += 1;
    b.durationSumMs += Math.max(0, opts.durationMs);
    b.histogram[histogramIndex(opts.durationMs)] += 1;

    // 4xx/5xx 或慢请求（>1000ms）记录访问错误/慢请求明细
    if (opts.status >= 400 || opts.durationMs >= 1000) {
      try {
        getObsDb()
          .prepare(
            `INSERT INTO obs_http_error_events (
              occurred_at, request_id, method, route_template, path,
              status, duration_ms, ip, user_agent, error_code, message
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            new Date().toISOString(),
            opts.requestId ?? null,
            method,
            routeTemplate,
            opts.path.slice(0, 400),
            opts.status,
            Math.round(opts.durationMs * 10) / 10,
            opts.ip && opts.ip !== "unknown" ? opts.ip.slice(0, 64) : null,
            opts.userAgent ? opts.userAgent.slice(0, 240) : null,
            opts.errorCode ?? null,
            opts.message ? opts.message.slice(0, 500) : null
          );
      } catch {
        // 不影响业务响应
      }
    }
  }

  /** 将内存桶累加 upsert 到 SQLite（累加而非覆盖，安全应对并发刷新） */
  public flush(): number {
    if (this.buckets.size === 0) return 0;
    const entries = Array.from(this.buckets.values());
    this.buckets.clear();

    try {
      const db = getObsDb();
      const selectExisting = db.prepare(`
        SELECT request_count, error_count, duration_sum_ms, histogram_json
        FROM obs_http_metric_buckets
        WHERE bucket_at = ? AND service = ? AND instance_id = ?
          AND route_template = ? AND method = ? AND status_class = ?
      `);
      const upsert = db.prepare(`
        INSERT INTO obs_http_metric_buckets (
          bucket_at, service, instance_id, route_template, method, status_class,
          request_count, error_count, duration_sum_ms, histogram_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(bucket_at, service, instance_id, route_template, method, status_class)
        DO UPDATE SET
          request_count = excluded.request_count,
          error_count = excluded.error_count,
          duration_sum_ms = excluded.duration_sum_ms,
          histogram_json = excluded.histogram_json
      `);

      const tx = db.transaction((list: MemBucket[]) => {
        for (const item of list) {
          const prev = selectExisting.get(
            item.bucketAt,
            OBS_CONFIG.service,
            OBS_CONFIG.instanceId,
            item.routeTemplate,
            item.method,
            item.statusClass
          ) as
            | {
                request_count: number;
                error_count: number;
                duration_sum_ms: number;
                histogram_json: string;
              }
            | undefined;

          let mergedHist = item.histogram;
          let reqCount = item.requestCount;
          let errCount = item.errorCount;
          let durSum = item.durationSumMs;

          if (prev) {
            reqCount += prev.request_count;
            errCount += prev.error_count;
            durSum += prev.duration_sum_ms;
            try {
              const prevHist = JSON.parse(prev.histogram_json) as number[];
              mergedHist = mergeHistograms([prevHist, item.histogram]);
            } catch {
              // 忽略损坏 JSON
            }
          }

          upsert.run(
            item.bucketAt,
            OBS_CONFIG.service,
            OBS_CONFIG.instanceId,
            item.routeTemplate,
            item.method,
            item.statusClass,
            reqCount,
            errCount,
            Math.round(durSum * 10) / 10,
            JSON.stringify(mergedHist)
          );
        }
      });
      tx(entries);
      return entries.length;
    } catch {
      return 0;
    }
  }
}

const g = globalThis as unknown as { __obsHttpMetrics?: HttpMetricsBuffer };
if (!g.__obsHttpMetrics) {
  g.__obsHttpMetrics = new HttpMetricsBuffer();
}

export const httpMetrics = g.__obsHttpMetrics;
