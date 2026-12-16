"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";
import AdminPagination from "@/components/admin/AdminPagination";
import {
  readUrlInt,
  readUrlParam,
  useSyncUrlParams,
} from "@/lib/use-admin-url-sync";

type LogRow = {
  id: number;
  code: string;
  project_id: string;
  project_title: string | null;
  ip: string | null;
  email: string | null;
  result: string;
  created_at: string;
};

export default function RecordsTable() {
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [filter, setFilter] = useState(() => readUrlParam("result"));
  const [projectId, setProjectId] = useState(() => readUrlParam("projectId"));
  const [from, setFrom] = useState(() => readUrlParam("from"));
  const [to, setTo] = useState(() => readUrlParam("to"));
  const [q, setQ] = useState(() => readUrlParam("q"));
  const [query, setQuery] = useState(() => readUrlParam("q"));
  const [page, setPage] = useState(() => readUrlInt("page", 1));
  const [pageSize, setPageSize] = useState(() => readUrlInt("pageSize", 20));
  const [total, setTotal] = useState(0);

  useSyncUrlParams({
    result: filter,
    projectId,
    from,
    to,
    q: query,
    page,
    pageSize,
  });

  const { loading } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (filter) params.set("result", filter);
      if (projectId) params.set("projectId", projectId);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (query) params.set("q", query);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      const res = await fetch(`/api/admin/records?${params.toString()}`);
      return await res.json();
    },
    [filter, projectId, from, to, query, page, pageSize],
    (data: {
      logs?: unknown[];
      total?: number;
      projects?: Array<{ id: string; title: string }>;
    }) => {
      setLogs((data.logs as LogRow[]) || []);
      setTotal(data.total || 0);
      if (data.projects) setProjects(data.projects);
    }
  );

  const exportParams = new URLSearchParams({ export: "csv" });
  if (filter) exportParams.set("result", filter);
  if (projectId) exportParams.set("projectId", projectId);
  if (from) exportParams.set("from", from);
  if (to) exportParams.set("to", to);
  if (query) exportParams.set("q", query);

  const hasFilters = Boolean(filter || projectId || from || to || query);

  function resetAll() {
    setFilter("");
    setProjectId("");
    setFrom("");
    setTo("");
    setQ("");
    setQuery("");
    setPage(1);
  }

  return (
    <div>
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">兑换记录</h1>
          <p className="mt-1 text-sm text-muted">共 {total} 条兑换记录</p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(q.trim());
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索兑换码 / 邮箱 / IP / 项目"
            aria-label="搜索兑换记录"
            className="w-56 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="submit"
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            搜索
          </button>
          <a
            href={`/api/admin/records?${exportParams.toString()}`}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            ⬇ 导出 CSV
          </a>
        </form>
      </div>

      <div className="mt-4 space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">结果：</span>
          {["", "success", "fail"].map((s) => (
            <button
              key={s || "all"}
              onClick={() => {
                setFilter(s);
                setPage(1);
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                filter === s
                  ? "bg-primary text-white"
                  : "border border-line bg-bg text-ink-soft hover:border-primary hover:text-primary"
              }`}
            >
              {s === "" ? "全部" : s === "success" ? "成功" : "失败"}
            </button>
          ))}

          <span className="ml-1 text-xs text-muted">商品/项目：</span>
          <select
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setPage(1);
            }}
            aria-label="按项目筛选"
            className="max-w-[240px] rounded-lg border border-line bg-bg px-2.5 py-1 text-xs text-ink outline-none focus:border-primary"
          >
            <option value="">全部项目</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={resetAll}
              className="ml-auto rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:border-primary hover:text-primary"
            >
              重置筛选
            </button>
          )}
        </div>

        <DateRangeFilter
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f);
            setTo(t);
            setPage(1);
          }}
        />
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[780px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">兑换码</th>
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">邮箱</th>
              <th className="px-4 py-3 font-medium">IP</th>
              <th className="px-4 py-3 font-medium">结果</th>
              <th className="px-4 py-3 font-medium">时间</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  暂无记录
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-mono text-xs text-ink">{l.code}</td>
                  <td className="px-4 py-3 text-ink-soft">{l.project_title || "—"}</td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{l.email || "—"}</td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{l.ip || "—"}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                        l.result === "success"
                          ? "bg-success/10 text-success"
                          : "bg-red-100 text-red-600"
                      }`}
                    >
                      {l.result === "success" ? "成功" : "失败"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{l.created_at}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 分页 */}
      <AdminPagination
        page={page}
        total={total}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
    </div>
  );
}
