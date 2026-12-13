import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { requireSuper } from "@/lib/auth";
import {
  computeQuantile,
  httpMetrics,
  mergeHistograms,
} from "@/lib/observability/http-metrics";
import { opsJson, parseRangeMs } from "@/lib/observability/api-envelope";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  // 先把当前内存桶刷入 DB，确保视图实时
  httpMetrics.flush();

  const { range, ms, sinceIso } = parseRangeMs(req.nextUrl.searchParams.get("range"), "24h");
  const db = getDb();

  const rows = db
    .prepare(
      `SELECT bucket_at, route_template, method, status_class,
              request_count, error_count, duration_sum_ms, histogram_json
       FROM obs_http_metric_buckets
       WHERE bucket_at >= ?
       ORDER BY bucket_at ASC`
    )
    .all(sinceIso) as Array<{
    bucket_at: string;
    route_template: string;
    method: string;
    status_class: string;
    request_count: number;
    error_count: number;
    duration_sum_ms: number;
    histogram_json: string;
  }>;

  let totalRequests = 0;
  let errors5xx = 0;
  let errors4xx = 0;
  let totalDuration = 0;
  const allHists: number[][] = [];
  const statusBreakdown: Record<string, number> = {
    "2xx": 0,
    "3xx": 0,
    "4xx": 0,
    "5xx": 0,
    other: 0,
  };

  type RouteAgg = {
    route: string;
    method: string;
    requests: number;
    errors5xx: number;
    errors4xx: number;
    durationSum: number;
    hists: number[][];
  };
  const routeMap = new Map<string, RouteAgg>();
  let latestBucketAt: string | null = null;

  for (const r of rows) {
    totalRequests += r.request_count;
    totalDuration += r.duration_sum_ms;
    statusBreakdown[r.status_class] = (statusBreakdown[r.status_class] ?? 0) + r.request_count;
    if (r.status_class === "5xx") errors5xx += r.request_count;
    if (r.status_class === "4xx") errors4xx += r.request_count;

    let hist: number[] = [];
    try {
      hist = JSON.parse(r.histogram_json) as number[];
      allHists.push(hist);
    } catch {
      // ignore
    }

    const rKey = `${r.method} ${r.route_template}`;
    let agg = routeMap.get(rKey);
    if (!agg) {
      agg = {
        route: r.route_template,
        method: r.method,
        requests: 0,
        errors5xx: 0,
        errors4xx: 0,
        durationSum: 0,
        hists: [],
      };
      routeMap.set(rKey, agg);
    }
    agg.requests += r.request_count;
    if (r.status_class === "5xx") agg.errors5xx += r.request_count;
    if (r.status_class === "4xx") agg.errors4xx += r.request_count;
    agg.durationSum += r.duration_sum_ms;
    if (hist.length > 0) agg.hists.push(hist);

    if (!latestBucketAt || r.bucket_at > latestBucketAt) latestBucketAt = r.bucket_at;
  }

  const merged = mergeHistograms(allHists);
  const routes = Array.from(routeMap.values())
    .map((a) => {
      const m = mergeHistograms(a.hists);
      return {
        method: a.method,
        route: a.route,
        requests: a.requests,
        errors5xx: a.errors5xx,
        errors4xx: a.errors4xx,
        errorRate5xx: a.requests > 0 ? Math.round((a.errors5xx / a.requests) * 10000) / 100 : 0,
        avgMs: a.requests > 0 ? Math.round((a.durationSum / a.requests) * 10) / 10 : null,
        p95Ms: computeQuantile(m, 0.95),
      };
    })
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 20);

  return opsJson(
    {
      range,
      windowStart: sinceIso,
      windowEnd: new Date().toISOString(),
      totalRequests,
      errors5xx,
      errors4xx,
      errorRate5xx:
        totalRequests > 0 ? Math.round((errors5xx / totalRequests) * 10000) / 100 : null,
      qpsAverage: Math.round((totalRequests / Math.max(ms / 1000, 1)) * 1000) / 1000,
      avgMs: totalRequests > 0 ? Math.round((totalDuration / totalRequests) * 10) / 10 : null,
      latencyMs: {
        p50: computeQuantile(merged, 0.5),
        p95: computeQuantile(merged, 0.95),
        p99: computeQuantile(merged, 0.99),
      },
      statusBreakdown,
      routes,
    },
    {
      dataAsOf: latestBucketAt,
      source: "http_metric_buckets",
      stale: false,
    }
  );
}
