"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";
import AdminPagination from "@/components/admin/AdminPagination";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import {
  readUrlInt,
  readUrlParam,
  useSyncUrlParams,
} from "@/lib/use-admin-url-sync";

type IssueRow = {
  id: number;
  grant_id: number;
  project_id: string;
  project_title: string | null;
  user_id: number | null;
  user_nickname: string | null;
  email: string | null;
  issue_type: string;
  description: string;
  status: "open" | "resolved" | "closed";
  admin_note: string | null;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
};

type Summary = {
  total: number;
  open: number;
  resolved: number;
  closed: number;
};

const ISSUE_TYPE_META: Record<string, { label: string; cls: string }> = {
  broken_link: { label: "链接失效", cls: "bg-red-100 text-red-700" },
  extract_code: { label: "提取码/缺文件", cls: "bg-amber-100 text-amber-800" },
  run_error: { label: "运行/环境报错", cls: "bg-blue-100 text-blue-700" },
  other: { label: "其他售后", cls: "bg-line text-ink-soft" },
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  open: { label: "待处理", cls: "bg-red-100 text-red-700" },
  resolved: { label: "已解决", cls: "bg-success/10 text-success" },
  closed: { label: "已关闭", cls: "bg-line text-muted" },
};

export default function IssuesManager() {
  const router = useRouter();
  const { toast, confirmDialog } = useAdminFeedback();
  const [issues, setIssues] = useState<IssueRow[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [summary, setSummary] = useState<Summary>({
    total: 0,
    open: 0,
    resolved: 0,
    closed: 0,
  });
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState(() => readUrlParam("status", "open"));
  const [typeFilter, setTypeFilter] = useState(() => readUrlParam("issueType"));
  const [projectFilter, setProjectFilter] = useState(() => readUrlParam("projectId"));
  const [from, setFrom] = useState(() => readUrlParam("from"));
  const [to, setTo] = useState(() => readUrlParam("to"));
  const [q, setQ] = useState(() => readUrlParam("q"));
  const [searchInput, setSearchInput] = useState(() => readUrlParam("q"));
  const [page, setPage] = useState(() => readUrlInt("page", 1));
  const [pageSize, setPageSize] = useState(() => readUrlInt("pageSize", 20));
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [activeIssue, setActiveIssue] = useState<IssueRow | null>(null);
  const [noteInput, setNoteInput] = useState("");
  const [notifyUser, setNotifyUser] = useState(true);
  const [saving, setSaving] = useState(false);

  useSyncUrlParams({
    status: statusFilter,
    issueType: typeFilter,
    projectId: projectFilter,
    from,
    to,
    q,
    page,
    pageSize,
  });

  const { loading, refresh } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (typeFilter) params.set("issueType", typeFilter);
      if (projectFilter) params.set("projectId", projectFilter);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (q) params.set("q", q);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      const res = await fetch(`/api/admin/issues?${params.toString()}`);
      return await res.json();
    },
    [statusFilter, typeFilter, projectFilter, from, to, q, page, pageSize],
    (data: {
      issues?: IssueRow[];
      total?: number;
      summary?: Summary;
      projects?: Array<{ id: string; title: string }>;
    }) => {
      setIssues(data.issues || []);
      setTotal(data.total || 0);
      setSelectedIds([]);
      if (data.summary) setSummary(data.summary);
      if (data.projects) setProjects(data.projects);
    }
  );

  const exportParams = new URLSearchParams({ export: "csv" });
  if (statusFilter) exportParams.set("status", statusFilter);
  if (typeFilter) exportParams.set("issueType", typeFilter);
  if (projectFilter) exportParams.set("projectId", projectFilter);
  if (from) exportParams.set("from", from);
  if (to) exportParams.set("to", to);
  if (q) exportParams.set("q", q);

  function toggleSelect(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function bulkUpdateStatus(nextStatus: "resolved" | "closed" | "open") {
    if (selectedIds.length === 0) return;
    const label = STATUS_META[nextStatus].label;
    const ok = await confirmDialog({
      title: `批量标记「${label}」`,
      message: `确定将已勾选的 ${selectedIds.length} 条工单全部标记为「${label}」？`,
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/admin/issues", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, status: nextStatus }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(`已批量更新 ${d.updated ?? selectedIds.length} 条工单为「${label}」`);
        setSelectedIds([]);
        refresh();
        router.refresh();
      } else {
        toast(d.error || "批量操作失败", "error");
      }
    } finally {
      setBulkBusy(false);
    }
  }

  function openHandleModal(item: IssueRow) {
    setActiveIssue(item);
    setNoteInput(item.admin_note || "");
    setNotifyUser(Boolean(item.email));
  }

  async function submitUpdate(nextStatus: "open" | "resolved" | "closed") {
    if (!activeIssue) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/issues/${activeIssue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          adminNote: noteInput,
          notifyUser: nextStatus !== "open" ? notifyUser : false,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(
          `工单 #${activeIssue.id} 已更新为「${STATUS_META[nextStatus].label}」${d.mailSent ? "，并已邮件回复买家" : ""}`
        );
        setActiveIssue(null);
        refresh();
        router.refresh();
      } else {
        toast(d.error || "更新失败", "error");
      }
    } finally {
      setSaving(false);
    }
  }

  async function quickStatus(item: IssueRow, nextStatus: "open" | "resolved" | "closed") {
    const res = await fetch(`/api/admin/issues/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: nextStatus,
        notifyUser: false,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      toast(`工单 #${item.id} 状态已更新为「${STATUS_META[nextStatus].label}」`);
      refresh();
      router.refresh();
    } else {
      toast(d.error || "更新状态失败", "error");
    }
  }

  async function removeIssue(item: IssueRow) {
    const ok = await confirmDialog({
      title: "删除售后工单",
      message: `确定删除工单 #${item.id}？此操作不可恢复。`,
      danger: true,
      confirmText: "删除",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/issues/${item.id}`, { method: "DELETE" });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      toast(`已删除工单 #${item.id}`);
      refresh();
      router.refresh();
    } else {
      toast(d.error || "删除失败", "error");
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            售后工单中心
          </h1>
          <p className="mt-1 text-sm text-muted">
            处理已购买家上报的链接失效、提取码错误、运行报错等交付问题，支持一键邮件回复
          </p>
        </div>
        <a
          href={`/api/admin/issues?${exportParams.toString()}`}
          className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
        >
          ⬇ 导出 CSV
        </a>
      </div>

      {/* 顶部状态汇总卡片 */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { key: "open", label: "待处理", count: summary.open, accent: "text-red-600" },
          { key: "resolved", label: "已解决", count: summary.resolved, accent: "text-success" },
          { key: "closed", label: "已关闭", count: summary.closed, accent: "text-muted" },
          { key: "", label: "全部工单", count: summary.total, accent: "text-ink" },
        ].map((card) => {
          const active = statusFilter === card.key;
          return (
            <button
              key={card.key || "all"}
              type="button"
              onClick={() => {
                setStatusFilter(card.key);
                setPage(1);
              }}
              className={`rounded-xl border px-4 py-3 text-left transition-colors ${
                active
                  ? "border-primary bg-primary-soft/50"
                  : "border-line bg-surface hover:border-primary/50"
              }`}
            >
              <div className="text-xs text-muted">{card.label}</div>
              <div className={`mt-1 text-2xl font-bold ${card.accent}`}>
                {card.count}
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
        >
          <option value="">全部问题类型</option>
          <option value="broken_link">链接失效</option>
          <option value="extract_code">提取码/缺文件</option>
          <option value="run_error">运行/环境报错</option>
          <option value="other">其他售后</option>
        </select>

        <select
          value={projectFilter}
          onChange={(e) => {
            setProjectFilter(e.target.value);
            setPage(1);
          }}
          className="max-w-[220px] rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
        >
          <option value="">全部项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQ(searchInput.trim());
            setPage(1);
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜邮箱 / 问题描述 / 备注..."
            className="w-52 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
          />
          <button
            type="submit"
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary/90"
          >
            搜索
          </button>
          {(typeFilter || projectFilter || from || to || q) && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter("");
                setProjectFilter("");
                setFrom("");
                setTo("");
                setSearchInput("");
                setQ("");
                setPage(1);
              }}
              className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:text-ink"
            >
              重置筛选
            </button>
          )}
        </form>
      </div>

      <div className="mt-2.5">
        <DateRangeFilter
          label="提交时间："
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f);
            setTo(t);
            setPage(1);
          }}
        />
      </div>

      {/* 批量操作条 */}
      {issues.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <label className="flex cursor-pointer items-center gap-1.5 text-muted">
            <input
              type="checkbox"
              checked={
                issues.length > 0 &&
                issues.every((it) => selectedIds.includes(it.id))
              }
              onChange={(e) =>
                setSelectedIds(e.target.checked ? issues.map((it) => it.id) : [])
              }
            />
            全选本页
          </label>
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft/50 px-3 py-1.5">
              <span className="font-medium text-ink">
                已选 {selectedIds.length} 条
              </span>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => bulkUpdateStatus("resolved")}
                className="rounded-md bg-primary px-2.5 py-1 font-medium text-white hover:bg-primary/90 disabled:opacity-40"
              >
                批量标记已解决
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => bulkUpdateStatus("closed")}
                className="rounded-md border border-line bg-surface px-2.5 py-1 text-ink-soft hover:border-primary hover:text-primary disabled:opacity-40"
              >
                批量关闭
              </button>
            </div>
          )}
        </div>
      )}

      {/* 工单列表 */}
      <div className="mt-4 space-y-3">
        {loading ? (
          <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-muted">
            加载中...
          </div>
        ) : issues.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-muted">
            暂无符合条件的售后工单
          </div>
        ) : (
          issues.map((item) => {
            const typeMeta = ISSUE_TYPE_META[item.issue_type] || ISSUE_TYPE_META.other;
            const statusMeta = STATUS_META[item.status] || STATUS_META.open;
            return (
              <div
                key={item.id}
                className="rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-primary/40"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(item.id)}
                        onChange={() => toggleSelect(item.id)}
                        aria-label={`选择工单 #${item.id}`}
                      />
                      <span className="font-mono text-muted">#{item.id}</span>
                      <span className={`rounded-md px-2 py-0.5 font-medium ${statusMeta.cls}`}>
                        {statusMeta.label}
                      </span>
                      <span className={`rounded-md px-2 py-0.5 font-medium ${typeMeta.cls}`}>
                        {typeMeta.label}
                      </span>
                      <Link
                        href={`/project/${item.project_id}`}
                        target="_blank"
                        className="font-medium text-ink hover:text-primary hover:underline"
                      >
                        {item.project_title || item.project_id}
                      </Link>
                      <span className="text-muted">·</span>
                      {item.user_id ? (
                        <Link
                          href={`/admin/users/${item.user_id}`}
                          className="text-primary hover:underline"
                        >
                          {item.user_nickname || item.email || `用户 #${item.user_id}`}
                        </Link>
                      ) : (
                        <span className="text-muted">{item.email || "匿名"}</span>
                      )}
                      <span className="text-muted">· 凭证 #{item.grant_id}</span>
                      <span className="text-muted">· {item.created_at}</span>
                    </div>

                    <p className="whitespace-pre-wrap text-sm text-ink">
                      {item.description}
                    </p>

                    {item.admin_note && (
                      <div className="rounded-xl border border-line bg-bg px-3 py-2 text-xs text-ink-soft">
                        <span className="font-medium text-ink">处理备注：</span>
                        {item.admin_note}
                        {item.handled_by && (
                          <span className="ml-2 text-muted">
                            （{item.handled_by} · {item.handled_at}）
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openHandleModal(item)}
                      className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary/90"
                    >
                      {item.status === "open" ? "处理并回复" : "编辑备注"}
                    </button>
                    {item.status !== "open" && (
                      <button
                        type="button"
                        onClick={() => quickStatus(item, "open")}
                        className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink-soft hover:border-primary hover:text-primary"
                      >
                        重新打开
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeIssue(item)}
                      className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:border-red-300 hover:text-red-600"
                    >
                      删除
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 分页 */}
      <AdminPagination
        page={page}
        total={total}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      {/* 处理弹窗 */}
      {activeIssue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => !saving && setActiveIssue(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">
                处理售后工单 #{activeIssue.id}
              </h2>
              <button
                type="button"
                onClick={() => setActiveIssue(null)}
                className="text-sm text-muted hover:text-ink"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 rounded-xl bg-bg p-3 text-xs text-ink-soft">
              <div className="font-medium text-ink">
                {activeIssue.project_title || activeIssue.project_id} ·{" "}
                {activeIssue.email || "无邮箱"}
              </div>
              <p className="mt-1 whitespace-pre-wrap">{activeIssue.description}</p>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-medium text-ink">
                处理备注 / 回复内容
              </label>
              <textarea
                rows={4}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="例如：已重新补传百度网盘链接并更新提取码，请在「我的兑换」重新点击下载。"
                className="mt-1.5 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
              />
            </div>

            {activeIssue.email && (
              <label className="mt-3 flex items-center gap-2 text-xs text-ink-soft">
                <input
                  type="checkbox"
                  checked={notifyUser}
                  onChange={(e) => setNotifyUser(e.target.checked)}
                  className="rounded border-line"
                />
                同时发送邮件通知买家（{activeIssue.email}）
              </label>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setActiveIssue(null)}
                className="rounded-lg border border-line px-3.5 py-2 text-xs text-ink-soft hover:text-ink"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => submitUpdate("closed")}
                className="rounded-lg border border-line px-3.5 py-2 text-xs font-medium text-ink-soft hover:border-amber-400 hover:text-amber-700 disabled:opacity-40"
              >
                标记关闭
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => submitUpdate("resolved")}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-40"
              >
                {saving ? "保存中..." : "标记已解决"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
