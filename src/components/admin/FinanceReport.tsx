"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";

type FinanceSummary = {
  order_count: number;
  total_revenue: number;
  api_orders: number;
  api_revenue: number;
  manual_orders: number;
};

type DailyRow = { day: string; orders: number; revenue: number };
type ProjectRevRow = {
  project_id: string;
  project_title: string;
  orders: number;
  revenue: number;
};
type ReconRow = {
  grant_id: number;
  created_at: string;
  project_id: string;
  project_title: string;
  code: string | null;
  issued_order_no: string | null;
  source: string;
  buyer: string;
  amount: number;
};

function fmtLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function defaultRange() {
  const now = new Date();
  const to = fmtLocalDate(now);
  const start = new Date(now);
  start.setDate(now.getDate() - 29);
  const from = fmtLocalDate(start);
  return { from, to };
}

export default function FinanceReport() {
  const init = defaultRange();
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [source, setSource] = useState("");
  const [page, setPage] = useState(1);

  const [summary, setSummary] = useState<FinanceSummary>({
    order_count: 0,
    total_revenue: 0,
    api_orders: 0,
    api_revenue: 0,
    manual_orders: 0,
  });
  const [dailyTrend, setDailyTrend] = useState<DailyRow[]>([]);
  const [byProject, setByProject] = useState<ProjectRevRow[]>([]);
  const [rows, setRows] = useState<ReconRow[]>([]);
  const [total, setTotal] = useState(0);

  const PAGE_SIZE = 25;

  const { loading } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams({
        from,
        to,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (source) params.set("source", source);
      const res = await fetch(`/api/admin/finance?${params.toString()}`);
      return await res.json();
    },
    [from, to, source, page],
    (data: {
      summary?: FinanceSummary;
      dailyTrend?: DailyRow[];
      byProject?: ProjectRevRow[];
      rows?: ReconRow[];
      total?: number;
    }) => {
      if (data.summary) setSummary(data.summary);
      setDailyTrend(data.dailyTrend || []);
      setByProject(data.byProject || []);
      setRows(data.rows || []);
      setTotal(data.total || 0);
    }
  );

  const exportUrl = (() => {
    const params = new URLSearchParams({ from, to });
    if (source) params.set("source", source);
    return `/api/admin/finance/export?${params.toString()}`;
  })();

  const maxDailyRev = Math.max(1, ...dailyTrend.map((d) => d.revenue));
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            财务对账与收入报表
          </h1>
          <p className="mt-1 text-sm text-muted">
            按成交价快照统计区间收入、项目排行与外部发卡订单对账明细
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DateRangeFilter
            label=""
            from={from}
            to={to}
            onChange={(f, t) => {
              if (!f && !t) {
                const def = defaultRange();
                setFrom(def.from);
                setTo(def.to);
              } else {
                setFrom(f);
                setTo(t);
              }
              setPage(1);
            }}
          />
          <select
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setPage(1);
            }}
            aria-label="渠道筛选"
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink"
          >
            <option value="">全部渠道</option>
            <option value="api">发卡 API 订单</option>
            <option value="redeem">站内兑换码</option>
            <option value="manual">后台手动发放</option>
          </select>
          <a
            href={exportUrl}
            download
            className="rounded-lg bg-primary px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            ⬇ 导出对账 CSV
          </a>
        </div>
      </div>

      {/* KPI 卡片 */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs text-muted">区间成交额</div>
          <div className="mt-1 font-display text-2xl font-bold text-primary">
            ¥{summary.total_revenue.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs text-muted">有效成交笔数</div>
          <div className="mt-1 font-display text-2xl font-bold text-ink">
            {summary.order_count}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs text-muted">发卡 API 成交</div>
          <div className="mt-1 font-display text-2xl font-bold text-success">
            ¥{summary.api_revenue.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="mt-0.5 text-[11px] text-muted">{summary.api_orders} 笔</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs text-muted">后台手动发放</div>
          <div className="mt-1 font-display text-2xl font-bold text-ink-soft">
            {summary.manual_orders} 笔
          </div>
        </div>
      </div>

      {/* 趋势 + 项目排行 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-sm font-semibold text-ink">📈 每日收入趋势</h2>
          {dailyTrend.length === 0 ? (
            <p className="mt-6 text-center text-xs text-muted">该时间段暂无成交记录</p>
          ) : (
            <div className="mt-4 flex h-40 items-end gap-1.5 overflow-x-auto pb-2">
              {dailyTrend.map((d) => {
                const h = Math.max(6, Math.round((d.revenue / maxDailyRev) * 120));
                return (
                  <div
                    key={d.day}
                    className="flex min-w-[20px] flex-1 flex-col items-center gap-1"
                    title={`${d.day}：¥${d.revenue}（${d.orders} 笔）`}
                  >
                    <div
                      className="w-full max-w-[24px] rounded-t bg-primary/80 transition-all hover:bg-primary"
                      style={{ height: `${h}px` }}
                    />
                    <span className="text-[10px] text-muted">{d.day.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-sm font-semibold text-ink">🏆 项目收入排行（Top 20）</h2>
          {byProject.length === 0 ? (
            <p className="mt-6 text-center text-xs text-muted">暂无数据</p>
          ) : (
            <div className="mt-3 max-h-48 space-y-2 overflow-y-auto text-xs">
              {byProject.map((p, idx) => (
                <div
                  key={p.project_id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-bg px-3 py-2"
                >
                  <span className="truncate font-medium text-ink">
                    {idx + 1}. {p.project_title}
                  </span>
                  <span className="shrink-0 font-mono font-semibold text-primary">
                    ¥{p.revenue.toFixed(2)} · {p.orders} 笔
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 对账明细表 */}
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="px-4 py-3 font-medium">成交时间</th>
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">渠道</th>
              <th className="px-4 py-3 font-medium">兑换码 / 外部订单号</th>
              <th className="px-4 py-3 font-medium">买家</th>
              <th className="px-4 py-3 text-right font-medium">成交价快照</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  暂无对账明细
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.grant_id} className="hover:bg-bg/40">
                  <td className="px-4 py-3 font-mono text-muted">{r.created_at}</td>
                  <td className="px-4 py-3 font-medium text-ink">{r.project_title}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-2 py-0.5 font-medium ${
                        r.issued_order_no
                          ? "bg-blue-50 text-blue-700"
                          : r.source === "manual"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-success/10 text-success"
                      }`}
                    >
                      {r.issued_order_no
                        ? "发卡API"
                        : r.source === "manual"
                          ? "手动发放"
                          : "站内兑换"}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-ink-soft">
                    <div>{r.code || "—"}</div>
                    {r.issued_order_no && (
                      <div className="text-[11px] text-blue-700">
                        单号: {r.issued_order_no}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{r.buyer}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-primary">
                    ¥{Number(r.amount || 0).toFixed(2)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>
            共 {total} 条，第 {page}/{totalPages} 页
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded-lg border border-line px-3 py-1 disabled:opacity-40"
            >
              上一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-line px-3 py-1 disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
