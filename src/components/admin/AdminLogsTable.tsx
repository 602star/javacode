"use client";

import { useState, useCallback, useEffect, useRef } from "react";

type LogTab = "system" | "access" | "login" | "operations" | "tasks";

const TABS: Array<{ key: LogTab; label: string; desc: string }> = [
  { key: "system", label: "系统日志", desc: "应用 warn/error/fatal 与重要系统事件索引（脱敏后入库）" },
  { key: "access", label: "访问日志", desc: "HTTP 4xx/5xx 错误与慢请求明细（支持按 Request ID 关联）" },
  { key: "login", label: "登录日志", desc: "管理员与前台用户登录成功、失败与限流拦截审计" },
  { key: "operations", label: "操作日志", desc: "后台管理数据变更与高危操作审计" },
  { key: "tasks", label: "任务日志", desc: "后台清理、备份等定时任务执行历史" },
];

const inputCls =
  "rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none";

function fmtTime(raw: unknown): string {
  if (!raw) return "-";
  const s = String(raw);
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString("zh-CN", { hour12: false });
}

function Badge({
  text,
  tone = "neutral",
}: {
  text: string;
  tone?: "neutral" | "success" | "warn" | "danger" | "info";
}) {
  const cls: Record<string, string> = {
    neutral: "bg-line text-muted",
    success: "bg-emerald-100 text-emerald-700",
    warn: "bg-amber-100 text-amber-700",
    danger: "bg-red-100 text-red-600",
    info: "bg-blue-100 text-blue-700",
  };
  return (
    <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${cls[tone]}`}>
      {text}
    </span>
  );
}

export default function AdminLogsTable() {
  const [tab, setTab] = useState<LogTab>("operations");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 筛选输入
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const [result, setResult] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [requestId, setRequestId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const skipNextTabEffectRef = useRef(false);

  const fetchLogs = useCallback(
    async (opts?: {
      cursor?: number | null;
      append?: boolean;
      overrideTab?: LogTab;
      overrideReqId?: string;
      overrideFilters?: {
        q?: string;
        level?: string;
        result?: string;
        statusFilter?: string;
        requestId?: string;
        from?: string;
        to?: string;
      };
    }) => {
      const targetTab = opts?.overrideTab ?? tab;
      const f = opts?.overrideFilters;
      const targetQ = f?.q !== undefined ? f.q : q;
      const targetLevel = f?.level !== undefined ? f.level : level;
      const targetResult = f?.result !== undefined ? f.result : result;
      const targetStatus = f?.statusFilter !== undefined ? f.statusFilter : statusFilter;
      const targetReqId =
        opts?.overrideReqId !== undefined
          ? opts.overrideReqId
          : f?.requestId !== undefined
            ? f.requestId
            : requestId;
      const targetFrom = f?.from !== undefined ? f.from : from;
      const targetTo = f?.to !== undefined ? f.to : to;
      const isAppend = Boolean(opts?.append);
      if (isAppend) setLoadingMore(true);
      else setLoading(true);

      try {
        const sp = new URLSearchParams();
        sp.set("type", targetTab);
        sp.set("limit", "40");
        if (opts?.cursor) sp.set("cursor", String(opts.cursor));
        if (targetQ.trim()) sp.set("q", targetQ.trim());
        if (targetLevel) sp.set("level", targetLevel);
        if (targetResult) sp.set("result", targetResult);
        if (targetStatus) sp.set("status", targetStatus);
        if (targetReqId.trim()) sp.set("requestId", targetReqId.trim());
        if (targetFrom) sp.set("from", targetFrom);
        if (targetTo) sp.set("to", targetTo);

        const res = await fetch(`/api/admin/ops/logs?${sp.toString()}`);
        const json = await res.json();
        const data = json.data ?? {};
        const list = (data.rows as Record<string, unknown>[]) || [];
        setRows((prev) => (isAppend ? [...prev, ...list] : list));
        setTotal(Number(data.total ?? 0));
        setNextCursor(data.nextCursor ?? null);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [tab, q, level, result, statusFilter, requestId, from, to]
  );

  useEffect(() => {
    if (skipNextTabEffectRef.current) {
      skipNextTabEffectRef.current = false;
      return;
    }
    let active = true;
    (async () => {
      try {
        const sp = new URLSearchParams();
        sp.set("type", tab);
        sp.set("limit", "40");
        const res = await fetch(`/api/admin/ops/logs?${sp.toString()}`);
        const json = await res.json();
        if (!active) return;
        const data = json.data ?? {};
        setRows((data.rows as Record<string, unknown>[]) || []);
        setTotal(Number(data.total ?? 0));
        setNextCursor(data.nextCursor ?? null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [tab]);

  function switchTab(next: LogTab) {
    setTab(next);
    setLevel("");
    setResult("");
    setStatusFilter("");
    setSelected(null);
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    void fetchLogs({ cursor: null, append: false });
  }

  function handleReset() {
    setQ("");
    setLevel("");
    setResult("");
    setStatusFilter("");
    setRequestId("");
    setFrom("");
    setTo("");
    void fetchLogs({
      cursor: null,
      append: false,
      overrideFilters: {
        q: "",
        level: "",
        result: "",
        statusFilter: "",
        requestId: "",
        from: "",
        to: "",
      },
    });
  }

  function jumpByRequestId(rid: string, targetTab: LogTab) {
    setRequestId(rid);
    setLevel("");
    setResult("");
    setStatusFilter("");
    setSelected(null);
    if (targetTab !== tab) {
      skipNextTabEffectRef.current = true;
      setTab(targetTab);
    }
    void fetchLogs({
      cursor: null,
      append: false,
      overrideTab: targetTab,
      overrideReqId: rid,
      overrideFilters: {
        level: "",
        result: "",
        statusFilter: "",
      },
    });
  }

  function copyText(text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedId(text);
    setTimeout(() => setCopiedId(null), 1500);
  }

  function exportCsv() {
    const sp = new URLSearchParams();
    sp.set("type", tab);
    if (q.trim()) sp.set("q", q.trim());
    if (level) sp.set("level", level);
    if (result) sp.set("result", result);
    if (statusFilter) sp.set("status", statusFilter);
    if (requestId.trim()) sp.set("requestId", requestId.trim());
    if (from) sp.set("from", from);
    if (to) sp.set("to", to);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/api/admin/ops/logs/export?${sp.toString()}`;
  }

  const currentTabMeta = TABS.find((t) => t.key === tab)!;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">日志管理</h1>
          <p className="mt-1 text-sm text-muted">
            {currentTabMeta.desc} · 共 {total} 条（时间按浏览器本地时区展示）
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void fetchLogs({ cursor: null, append: false })}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary"
          >
            刷新
          </button>
          <button
            onClick={exportCsv}
            disabled={total === 0}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            ⬇️ 导出安全 CSV
          </button>
        </div>
      </div>

      {/* 1Panel 风格分类切换 */}
      <div className="mt-5 flex flex-wrap gap-2 border-b border-line pb-3">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => switchTab(t.key)}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? "bg-primary text-white"
                : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 独立筛选栏 */}
      <form onSubmit={handleSearch} className="mt-4 rounded-2xl border border-line bg-surface p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="关键词搜索"
            className={`${inputCls} w-full`}
          />
          <input
            value={requestId}
            onChange={(e) => setRequestId(e.target.value)}
            placeholder="按 Request ID 精确关联"
            className={`${inputCls} w-full font-mono text-xs`}
          />

          {tab === "system" && (
            <select value={level} onChange={(e) => setLevel(e.target.value)} className={`${inputCls} w-full`}>
              <option value="">全部级别</option>
              <option value="info">info</option>
              <option value="warn">warn</option>
              <option value="error">error</option>
              <option value="fatal">fatal</option>
            </select>
          )}
          {tab === "access" && (
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} w-full`}>
              <option value="">全部异常/慢请求</option>
              <option value="5xx">仅 5xx 错误</option>
              <option value="4xx">仅 4xx 错误</option>
              <option value="slow">慢请求 (≥1000ms)</option>
            </select>
          )}
          {tab === "login" && (
            <select value={result} onChange={(e) => setResult(e.target.value)} className={`${inputCls} w-full`}>
              <option value="">全部结果</option>
              <option value="success">成功 (success)</option>
              <option value="failure">失败 (failure)</option>
              <option value="blocked">拦截 (blocked)</option>
            </select>
          )}
          {tab === "operations" && (
            <select value={level} onChange={(e) => setLevel(e.target.value)} className={`${inputCls} w-full`}>
              <option value="">全部级别</option>
              <option value="info">常规</option>
              <option value="warn">留意</option>
              <option value="danger">高风险</option>
            </select>
          )}
          {tab === "tasks" && (
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} w-full`}>
              <option value="">全部状态</option>
              <option value="success">成功</option>
              <option value="failed">失败</option>
              <option value="timeout">超时</option>
            </select>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-primary py-2 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              筛选
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="rounded-lg border border-line px-3 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary"
            >
              重置
            </button>
          </div>
        </div>
        {tab !== "tasks" && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>日期范围：</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} py-1 text-xs`} />
            <span>至</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${inputCls} py-1 text-xs`} />
          </div>
        )}
      </form>

      {/* 分类独立表头列表 */}
      <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-bg text-left text-xs text-muted">
              {tab === "system" && (
                <tr>
                  <th className="px-4 py-2.5">时间</th>
                  <th className="px-4 py-2.5">级别</th>
                  <th className="px-4 py-2.5">组件</th>
                  <th className="px-4 py-2.5">消息</th>
                  <th className="px-4 py-2.5">Request ID</th>
                </tr>
              )}
              {tab === "access" && (
                <tr>
                  <th className="px-4 py-2.5">时间</th>
                  <th className="px-4 py-2.5">方法 / 路由</th>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="px-4 py-2.5">耗时</th>
                  <th className="px-4 py-2.5">IP</th>
                  <th className="px-4 py-2.5">Request ID</th>
                </tr>
              )}
              {tab === "login" && (
                <tr>
                  <th className="px-4 py-2.5">时间</th>
                  <th className="px-4 py-2.5">身份</th>
                  <th className="px-4 py-2.5">结果 / 原因</th>
                  <th className="px-4 py-2.5">账号摘要</th>
                  <th className="px-4 py-2.5">IP</th>
                  <th className="px-4 py-2.5">Request ID</th>
                </tr>
              )}
              {tab === "operations" && (
                <tr>
                  <th className="px-4 py-2.5">时间</th>
                  <th className="px-4 py-2.5">级别</th>
                  <th className="px-4 py-2.5">操作人</th>
                  <th className="px-4 py-2.5">操作</th>
                  <th className="px-4 py-2.5">对象 / 详情</th>
                  <th className="px-4 py-2.5">IP</th>
                </tr>
              )}
              {tab === "tasks" && (
                <tr>
                  <th className="px-4 py-2.5">开始时间</th>
                  <th className="px-4 py-2.5">任务名</th>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="px-4 py-2.5">耗时</th>
                  <th className="px-4 py-2.5">执行结果 / 详情</th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    加载中...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    暂无匹配的日志记录
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const id = String(r.id);
                  const reqId = r.request_id ? String(r.request_id) : null;
                  return (
                    <tr
                      key={id}
                      onClick={() => setSelected(r)}
                      className="cursor-pointer hover:bg-bg"
                    >
                      {tab === "system" && (
                        <>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">{fmtTime(r.created_at)}</td>
                          <td className="px-4 py-2.5">
                            <Badge
                              text={String(r.level)}
                              tone={
                                r.level === "fatal" || r.level === "error"
                                  ? "danger"
                                  : r.level === "warn"
                                    ? "warn"
                                    : "info"
                              }
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink-soft">
                            {String(r.component)}
                          </td>
                          <td className="max-w-md truncate px-4 py-2.5 text-ink">{String(r.message)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">
                            {reqId ?? "-"}
                          </td>
                        </>
                      )}

                      {tab === "access" && (
                        <>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">{fmtTime(r.occurred_at)}</td>
                          <td className="px-4 py-2.5 font-mono text-xs text-ink">
                            <span className="mr-1.5 font-semibold text-primary">{String(r.method)}</span>
                            {String(r.route_template)}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge
                              text={String(r.status)}
                              tone={Number(r.status) >= 500 ? "danger" : Number(r.status) >= 400 ? "warn" : "success"}
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-soft">
                            {Number(r.duration_ms ?? 0)} ms
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">
                            {String(r.ip ?? "-")}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">
                            {reqId ?? "-"}
                          </td>
                        </>
                      )}

                      {tab === "login" && (
                        <>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">{fmtTime(r.occurred_at)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <Badge text={r.actor_type === "admin" ? "管理员" : "前台用户"} tone={r.actor_type === "admin" ? "info" : "neutral"} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <Badge
                              text={String(r.result)}
                              tone={r.result === "success" ? "success" : r.result === "blocked" ? "danger" : "warn"}
                            />
                            {Boolean(r.reason_code) && (
                              <span className="ml-2 font-mono text-xs text-muted">{String(r.reason_code)}</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">
                            {r.identifier_hash ? `#${String(r.identifier_hash)}` : "-"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">
                            {String(r.ip ?? "-")}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">
                            {reqId ?? "-"}
                          </td>
                        </>
                      )}

                      {tab === "operations" && (
                        <>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">{fmtTime(r.created_at)}</td>
                          <td className="px-4 py-2.5">
                            <Badge
                              text={r.level === "danger" ? "高风险" : r.level === "warn" ? "留意" : "常规"}
                              tone={r.level === "danger" ? "danger" : r.level === "warn" ? "warn" : "neutral"}
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-ink-soft">
                            {r.username ? String(r.username) : <span className="text-muted">未登录</span>}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink">
                            {String(r.action)}
                          </td>
                          <td className="max-w-md truncate px-4 py-2.5 text-ink-soft">
                            {Boolean(r.target) && <span className="mr-1 font-mono text-xs text-muted">{String(r.target)} ·</span>}
                            {String(r.detail ?? "")}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">
                            {String(r.ip ?? "-")}
                          </td>
                        </>
                      )}

                      {tab === "tasks" && (
                        <>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">{fmtTime(r.started_at)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink">{String(r.job_key)}</td>
                          <td className="px-4 py-2.5">
                            <Badge
                              text={String(r.status)}
                              tone={r.status === "success" ? "success" : r.status === "timeout" ? "warn" : "danger"}
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-soft">
                            {r.duration_ms != null ? `${String(r.duration_ms)} ms` : "-"}
                          </td>
                          <td className="max-w-md truncate px-4 py-2.5 text-ink-soft">
                            {String(r.detail ?? r.error_code ?? "-")}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 游标加载更多 */}
      {nextCursor !== null && (
        <div className="mt-4 flex justify-center">
          <button
            onClick={() => void fetchLogs({ cursor: nextCursor, append: true })}
            disabled={loadingMore}
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            {loadingMore ? "加载中..." : "加载更多（游标分页）"}
          </button>
        </div>
      )}

      {/* 右侧详情抽屉 */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/30"
          onClick={() => setSelected(null)}
        >
          <div
            className="flex h-full w-full max-w-xl flex-col border-l border-line bg-surface p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-ink">
                  {currentTabMeta.label}详情 #{String(selected.id)}
                </h2>
                {Boolean(selected.request_id) && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-muted">{String(selected.request_id)}</span>
                    <button
                      onClick={() => copyText(String(selected.request_id))}
                      className="rounded border border-line px-1.5 py-0.5 text-ink-soft hover:border-primary hover:text-primary"
                    >
                      {copiedId === String(selected.request_id) ? "已复制" : "复制 ID"}
                    </button>
                    <button
                      onClick={() => jumpByRequestId(String(selected.request_id), "system")}
                      className="rounded border border-line px-1.5 py-0.5 text-primary hover:bg-primary-soft"
                    >
                      查关联系统日志
                    </button>
                    <button
                      onClick={() => jumpByRequestId(String(selected.request_id), "access")}
                      className="rounded border border-line px-1.5 py-0.5 text-primary hover:bg-primary-soft"
                    >
                      查关联访问日志
                    </button>
                  </div>
                )}
              </div>
              <button
                onClick={() => setSelected(null)}
                className="rounded-lg border border-line px-2.5 py-1 text-sm text-muted hover:text-ink"
              >
                关闭
              </button>
            </div>

            <div className="mt-4 flex-1 space-y-3 overflow-y-auto text-xs">
              <pre className="whitespace-pre-wrap break-all rounded-xl border border-line bg-bg p-3 font-mono text-ink-soft">
                {JSON.stringify(selected, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
