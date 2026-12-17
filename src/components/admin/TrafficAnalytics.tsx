"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { formatNumber } from "@/lib/format";

type TrafficData = {
  scope: string;
  range: string;
  pv: number;
  uv: number;
  sessions: number;
  activeVisitors5m: number;
  activeVisitors30m: number;
  newVisitors: number;
  returningVisitors: number;
  loggedInVisitors: number;
  botExcludedCount: number;
  geoUnknownRatio: number | null;
  uvMethod: string;
  onlineMethod: string;
  trend: Array<{ bucket: string; pv: number; sessions: number }>;
  topPages: Array<{ path: string; pv: number; sessions: number }>;
  regions: Array<{ code: string; label: string; pv: number; ratio: number }>;
};

type Meta = {
  generatedAt: string;
  dataAsOf: string | null;
  source: string;
  stale: boolean;
};

const RANGES = [
  { value: "1h", label: "最近 1 小时" },
  { value: "24h", label: "最近 24 小时" },
  { value: "7d", label: "最近 7 天" },
  { value: "30d", label: "最近 30 天" },
];

export default function TrafficAnalytics() {
  const [range, setRange] = useState("24h");
  const [data, setData] = useState<TrafficData | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (r: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/ops/traffic?range=${r}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || `加载访问分析失败（HTTP ${res.status}）`);
        return;
      }
      setData(json.data ?? null);
      setMeta(json.meta ?? null);
    } catch {
      setError("网络错误，无法加载访问分析数据");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/admin/ops/traffic?range=${range}`);
        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setError(json.error || `加载访问分析失败（HTTP ${res.status}）`);
          return;
        }
        setError("");
        setData(json.data ?? null);
        setMeta(json.meta ?? null);
      } catch {
        if (active) setError("网络错误，无法加载访问分析数据");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [range]);

  const maxTrend = data?.trend?.length ? Math.max(1, ...data.trend.map((t) => t.pv)) : 1;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">访问分析</h1>
          <p className="mt-1 text-sm text-muted">
            网站页面 PV / 独立访客 UV / 近 5 分钟活跃 / 热门归一化页面与地区分布
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {RANGES.map((r) => (
            <button
              key={r.value}
              onClick={() => setRange(r.value)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                range === r.value
                  ? "bg-primary text-white"
                  : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
              }`}
            >
              {r.label}
            </button>
          ))}
          <button
            onClick={() => void load(range)}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink-soft hover:border-primary hover:text-primary"
          >
            刷新
          </button>
          <Link
            href="/admin/logs"
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink-soft hover:border-primary hover:text-primary"
          >
            查看日志 →
          </Link>
        </div>
      </div>

      {/* 口径透明提示（设计基线 3.3.1 / 5.5） */}
      <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-2.5 text-xs text-blue-800">
        口径说明：近 5 分钟活跃人数为窗口内产生过页面浏览的唯一访客数，不等于 WebSocket 实时连接数；
        UV 按所选窗口内一方匿名哈希精确去重，不跨桶直接相加；已自动过滤常见爬虫与健康探针。
        {meta?.dataAsOf && (
          <span className="ml-2 font-mono opacity-80">
            最近采集：{new Date(meta.dataAsOf).toLocaleString("zh-CN", { hour12: false })}
          </span>
        )}
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
          {error}
        </div>
      )}

      {loading && !data ? (
        <p className="mt-6 text-sm text-muted">加载中...</p>
      ) : !data ? (
        <p className="mt-6 text-sm text-red-600">{error || "加载失败，请刷新重试。"}</p>
      ) : (
        <>
          {/* 4 张核心卡片 */}
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="text-sm text-muted">页面浏览量 PV</div>
              <div className="mt-2 font-display text-3xl font-semibold text-ink">
                {formatNumber(data.pv)}
              </div>
              <div className="mt-1 text-xs text-muted">已排除爬虫与探针</div>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="text-sm text-muted">独立访客 UV</div>
              <div className="mt-2 font-display text-3xl font-semibold text-ink">
                {formatNumber(data.uv)}
              </div>
              <div className="mt-1 text-xs text-muted">一方匿名 HMAC 去重 / 已登录用户</div>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="text-sm text-muted">近 5 分钟活跃</div>
              <div className="mt-2 font-display text-3xl font-semibold text-primary">
                {formatNumber(data.activeVisitors5m)}
              </div>
              <div className="mt-1 text-xs text-muted">
                近 30 分钟活跃：{formatNumber(data.activeVisitors30m)} 人
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="text-sm text-muted">会话数 Sessions</div>
              <div className="mt-2 font-display text-3xl font-semibold text-ink">
                {formatNumber(data.sessions)}
              </div>
              <div className="mt-1 text-xs text-muted">30 分钟无活动切分新会话</div>
            </div>
          </div>

          {/* 访问趋势 + 地区分布 */}
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-line bg-surface p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-ink">访问趋势 (PV)</h2>
                <span className="text-xs text-muted">
                  {range === "7d" || range === "30d" ? "按日聚合" : "按小时聚合"} · 仅 Web 页面
                </span>
              </div>
              {data.trend.length === 0 ? (
                <p className="mt-8 text-center text-sm text-muted">所选窗口暂无前台访问数据</p>
              ) : (
                <div className="mt-5 flex h-44 items-end gap-1">
                  {data.trend.map((t) => (
                    <div key={t.bucket} className="group flex flex-1 flex-col items-center gap-1">
                      <span className="text-[10px] text-muted opacity-0 group-hover:opacity-100">
                        {t.pv}
                      </span>
                      <div
                        className="w-full min-w-[4px] rounded-t bg-primary/75 transition-colors group-hover:bg-primary"
                        style={{ height: `${Math.max(3, (t.pv / maxTrend) * 100)}%` }}
                        title={`${t.bucket}: PV ${t.pv} / 会话 ${t.sessions}`}
                      />
                      <span className="truncate text-[10px] text-muted">
                        {t.bucket.length > 10 ? t.bucket.slice(11, 16) : t.bucket.slice(5)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5">
              <h2 className="font-display text-base font-semibold text-ink">访客所在国家 / 地区</h2>
              <p className="mt-0.5 text-xs text-muted">
                来自可信 CDN 国家头（无数据源时标为未知）
              </p>
              {data.regions.length === 0 ? (
                <p className="mt-6 text-center text-sm text-muted">暂无地区数据</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {data.regions.map((r) => (
                    <div key={r.code}>
                      <div className="flex justify-between text-xs">
                        <span className="text-ink-soft">{r.label}</span>
                        <span className="font-mono text-muted">
                          {r.pv} ({r.ratio}%)
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${Math.min(100, r.ratio)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 热门页面 + 访客质量 */}
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-line bg-surface p-5 lg:col-span-2">
              <h2 className="font-display text-base font-semibold text-ink">热门页面（归一化路径）</h2>
              {data.topPages.length === 0 ? (
                <p className="mt-4 text-sm text-muted">暂无数据</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted">
                      <tr className="border-b border-line">
                        <th className="py-2 font-medium">页面路径模板</th>
                        <th className="py-2 text-right font-medium">PV</th>
                        <th className="py-2 text-right font-medium">会话入口</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {data.topPages.map((p) => (
                        <tr key={p.path}>
                          <td className="py-2 font-mono text-xs text-ink-soft">{p.path}</td>
                          <td className="py-2 text-right font-medium text-ink">{formatNumber(p.pv)}</td>
                          <td className="py-2 text-right text-muted">{formatNumber(p.sessions)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5">
              <h2 className="font-display text-base font-semibold text-ink">访问质量与口径</h2>
              <div className="mt-3 divide-y divide-line text-sm">
                <div className="flex justify-between py-2">
                  <span className="text-muted">新访客</span>
                  <span className="font-medium text-ink">{formatNumber(data.newVisitors)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-muted">回访访客</span>
                  <span className="font-medium text-ink">{formatNumber(data.returningVisitors)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-muted">已登录访客</span>
                  <span className="font-medium text-ink">{formatNumber(data.loggedInVisitors)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-muted">本实例已排除 Bot</span>
                  <span className="font-medium text-ink">{formatNumber(data.botExcludedCount)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-muted">地区无法识别率</span>
                  <span className="font-medium text-ink">
                    {data.geoUnknownRatio === null ? "未采集" : `${data.geoUnknownRatio}%`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
