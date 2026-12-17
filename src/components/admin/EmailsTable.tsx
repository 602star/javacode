"use client";

import { Fragment, useEffect, useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";
import AdminPagination from "@/components/admin/AdminPagination";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import {
  readUrlInt,
  readUrlParam,
  useSyncUrlParams,
} from "@/lib/use-admin-url-sync";

type EmailRow = {
  id: number;
  recipient: string;
  subject: string;
  body?: string;
  body_preview?: string;
  status: string;
  error: string | null;
  created_at: string;
  sent_at: string | null;
};

type TemplateRow = {
  id: number;
  name: string;
  subject: string;
  body: string;
  created_at: string;
  updated_at: string;
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  sent: { label: "已发送", cls: "bg-success/10 text-success" },
  pending: { label: "待发送", cls: "bg-line text-muted" },
  skipped: { label: "未配置SMTP", cls: "bg-amber-100 text-amber-700" },
  failed: { label: "发送失败", cls: "bg-red-100 text-red-600" },
};

export default function EmailsTable({ role = "support" }: { role?: string }) {
  const { toast, confirmDialog } = useAdminFeedback();
  const canManageBroadcast = role !== "support";
  const isSuper = role === "super";
  const [activeTab, setActiveTab] = useState<"outbox" | "broadcast" | "templates">("outbox");
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [filter, setFilter] = useState(() => readUrlParam("status"));
  const [searchInput, setSearchInput] = useState(() => readUrlParam("q"));
  const [q, setQ] = useState(() => readUrlParam("q"));
  const [from, setFrom] = useState(() => readUrlParam("from"));
  const [to, setTo] = useState(() => readUrlParam("to"));
  const [page, setPage] = useState(() => readUrlInt("page", 1));
  const [pageSize, setPageSize] = useState(() => readUrlInt("pageSize", 20));
  const [total, setTotal] = useState(0);

  useSyncUrlParams({
    status: filter,
    q,
    from,
    to,
    page,
    pageSize,
  });
  const [configured, setConfigured] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [resendingId, setResendingId] = useState<number | null>(null);
  const [bulkResending, setBulkResending] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // 模板管理状态
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [editingTpl, setEditingTpl] = useState<TemplateRow | null>(null);
  const [tplName, setTplName] = useState("");
  const [tplSubject, setTplSubject] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);

  // 主动群发状态
  const [audience, setAudience] = useState<"project_buyers" | "all_buyers" | "all_users">(
    "project_buyers"
  );
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [sampleEmails, setSampleEmails] = useState<string[]>([]);
  const [bcSubject, setBcSubject] = useState("");
  const [bcBody, setBcBody] = useState("");
  const [sendingBc, setSendingBc] = useState(false);

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (filter) params.set("status", filter);
      if (q) params.set("q", q);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      const res = await fetch(`/api/admin/emails?${params.toString()}`);
      return await res.json();
    },
    [filter, q, from, to, page, pageSize],
    (data: {
      emails?: unknown[];
      total?: number;
      configured?: boolean;
    }) => {
      setEmails((data.emails as EmailRow[]) || []);
      setTotal(data.total || 0);
      setConfigured(Boolean(data.configured));
    }
  );

  async function loadTemplates() {
    const res = await fetch("/api/admin/emails/templates");
    if (res.ok) {
      const data = await res.json();
      setTemplates(data.templates || []);
    }
  }

  useEffect(() => {
    if (!canManageBroadcast) return;
    if (activeTab !== "templates" && activeTab !== "broadcast") return;
    let cancelled = false;
    fetch("/api/admin/emails/templates")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setTemplates(data.templates || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeTab, canManageBroadcast]);

  useEffect(() => {
    if (!canManageBroadcast || activeTab !== "broadcast") return;
    let cancelled = false;
    const params = new URLSearchParams({ audience });
    if (audience === "project_buyers" && projectId) {
      params.set("projectId", projectId);
    }
    fetch(`/api/admin/emails/broadcast?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        setRecipientCount(d.count ?? 0);
        setSampleEmails(d.sampleEmails || []);
        if (d.projects) setProjects(d.projects);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeTab, audience, projectId, canManageBroadcast]);

  async function handleResend(m: EmailRow) {
    const ok = await confirmDialog({
      title: "重新发送邮件",
      message: `确定重新发送邮件给「${m.recipient}」？`,
      confirmText: "重发",
    });
    if (!ok) return;
    setResendingId(m.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/emails/${m.id}/resend`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice({ ok: true, text: `已重新发送至 ${m.recipient}` });
        toast(`已重新发送至 ${m.recipient}`);
        load();
      } else {
        const msg = data.error || "重发失败";
        setNotice({ ok: false, text: msg });
        toast(msg, "error");
        load();
      }
    } catch {
      setNotice({ ok: false, text: "网络错误，重发失败" });
      toast("网络错误，重发失败", "error");
    } finally {
      setResendingId(null);
    }
  }

  async function handleBulkResend() {
    const ok = await confirmDialog({
      title: "一键重发邮件",
      message: "确定一键重发最近 30 封失败/未发送的邮件？",
      confirmText: "开始重发",
    });
    if (!ok) return;
    setBulkResending(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/emails", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice({
          ok: true,
          text:
            data.total === 0
              ? "没有待重发的失败/未发邮件"
              : `批量重发完成：成功 ${data.sent} 封，失败 ${data.failed} 封`,
        });
        load();
      } else {
        setNotice({ ok: false, text: data.error || "批量重发失败" });
      }
    } catch {
      setNotice({ ok: false, text: "网络错误，批量重发失败" });
    } finally {
      setBulkResending(false);
    }
  }

  async function saveTemplate(e: React.FormEvent) {
    e.preventDefault();
    setSavingTpl(true);
    setNotice(null);
    try {
      const url = editingTpl
        ? `/api/admin/emails/templates/${editingTpl.id}`
        : "/api/admin/emails/templates";
      const res = await fetch(url, {
        method: editingTpl ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: tplName,
          subject: tplSubject,
          body: tplBody,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice({
          ok: true,
          text: editingTpl ? "模板已更新" : "已新增邮件模板",
        });
        setEditingTpl(null);
        setTplName("");
        setTplSubject("");
        setTplBody("");
        await loadTemplates();
      } else {
        setNotice({ ok: false, text: data.error || "保存模板失败" });
      }
    } finally {
      setSavingTpl(false);
    }
  }

  async function deleteTemplate(t: TemplateRow) {
    const ok = await confirmDialog({
      title: "删除邮件模板",
      message: `确定删除模板「${t.name}」？此操作不可恢复。`,
      danger: true,
      confirmText: "删除",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/emails/templates/${t.id}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setNotice({ ok: true, text: `已删除模板「${t.name}」` });
      toast(`已删除模板「${t.name}」`);
      if (editingTpl?.id === t.id) {
        setEditingTpl(null);
        setTplName("");
        setTplSubject("");
        setTplBody("");
      }
      await loadTemplates();
    } else {
      const errMsg = data.error || "删除模板失败";
      setNotice({ ok: false, text: errMsg });
      toast(errMsg, "error");
    }
  }

  function applyTemplateToBroadcast(t: TemplateRow) {
    setBcSubject(t.subject);
    setBcBody(t.body);
    setActiveTab("broadcast");
    setNotice({ ok: true, text: `已载入模板「${t.name}」，可修改后群发` });
  }

  async function handleBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!recipientCount || recipientCount <= 0) {
      setNotice({ ok: false, text: "当前筛选条件下没有可发送的收件人" });
      return;
    }
    const ok = await confirmDialog({
      title: "确认发起群发",
      message: `确定向 ${recipientCount} 位用户群发通知邮件？\n\n主题：${bcSubject}`,
      confirmText: "确认群发",
    });
    if (!ok) return;
    setSendingBc(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/emails/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audience,
          projectId,
          subject: bcSubject,
          body: bcBody,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice({ ok: true, text: data.message || "已加入群发队列" });
        setActiveTab("outbox");
        setTimeout(() => load(), 800);
      } else {
        setNotice({ ok: false, text: data.error || "群发失败" });
      }
    } finally {
      setSendingBc(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            邮件中心
          </h1>
          <p className="mt-1 text-sm text-muted">
            发件箱记录、自定义邮件模板维护，以及面向已购/注册用户的主动通知群发
          </p>
        </div>
        {activeTab === "outbox" && configured && (
          <button
            type="button"
            disabled={bulkResending}
            onClick={handleBulkResend}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            {bulkResending ? "批量重发中..." : "🔁 一键重发失败/未发邮件"}
          </button>
        )}
      </div>

      {/* 顶部功能 Tab */}
      <div className="mt-5 flex gap-1 border-b border-line">
        {[
          { key: "outbox", label: `发件箱 (${total})` },
          ...(canManageBroadcast
            ? [
                { key: "broadcast", label: "📣 主动群发" },
                { key: "templates", label: "📝 邮件模板" },
              ]
            : []),
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setActiveTab(t.key as "outbox" | "broadcast" | "templates");
              setNotice(null);
            }}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === t.key
                ? "border-primary text-primary"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!configured && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          未配置 SMTP：邮件将存入发件箱但不会实际发送。
          {isSuper ? (
            <>
              请到
              <a
                href="/admin/settings"
                className="mx-1 font-medium underline underline-offset-2"
              >
                站点设置 → 邮件发送（SMTP）
              </a>
              填写并保存，保存后立即生效。
            </>
          ) : (
            <span>请联系超级管理员配置 SMTP。</span>
          )}
        </div>
      )}

      {notice && (
        <div
          className={`mt-4 rounded-xl border px-4 py-2.5 text-sm ${
            notice.ok
              ? "border-success/30 bg-success/10 text-success"
              : "border-red-300 bg-red-50 text-red-600"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* ========== Tab 1: 发件箱 ========== */}
      {activeTab === "outbox" && (
        <>
          <div className="mt-5 space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">状态：</span>
              {["", "sent", "pending", "skipped", "failed"].map((s) => (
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
                  {s === "" ? "全部" : STATUS_META[s]?.label || s}
                </button>
              ))}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setQ(searchInput.trim());
                  setPage(1);
                }}
                className="ml-auto flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="搜收件人 / 主题 / 内容..."
                  className="w-52 rounded-lg border border-line bg-bg px-3 py-1 text-xs text-ink outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-3 py-1 text-xs font-medium text-white hover:bg-primary/90"
                >
                  搜索
                </button>
                {(filter || q || from || to) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter("");
                      setSearchInput("");
                      setQ("");
                      setFrom("");
                      setTo("");
                      setPage(1);
                    }}
                    className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-ink"
                  >
                    重置
                  </button>
                )}
              </form>
            </div>

            <DateRangeFilter
              label="发送时间："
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
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-4 py-3 font-medium">收件人</th>
                  <th className="px-4 py-3 font-medium">主题</th>
                  <th className="px-4 py-3 font-medium">状态</th>
                  <th className="px-4 py-3 font-medium">创建时间</th>
                  <th className="px-4 py-3 font-medium">内容</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-muted">
                      加载中...
                    </td>
                  </tr>
                ) : emails.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-muted">
                      暂无邮件
                    </td>
                  </tr>
                ) : (
                  emails.map((m) => (
                    <Fragment key={m.id}>
                      <tr className="border-b border-line">
                        <td className="px-4 py-3 text-ink">{m.recipient}</td>
                        <td className="px-4 py-3 text-ink-soft">{m.subject}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                              STATUS_META[m.status]?.cls || "bg-line text-muted"
                            }`}
                          >
                            {STATUS_META[m.status]?.label || m.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-ink-soft">
                          {m.created_at}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <button
                              onClick={() =>
                                setExpanded(expanded === m.id ? null : m.id)
                              }
                              className="text-xs text-primary hover:underline"
                            >
                              {expanded === m.id ? "收起" : "查看"}
                            </button>
                            {m.status !== "sent" && (
                              <button
                                onClick={() => handleResend(m)}
                                disabled={resendingId === m.id}
                                className="text-xs font-medium text-success hover:underline disabled:opacity-40"
                              >
                                {resendingId === m.id ? "发送中..." : "重发"}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {expanded === m.id && (
                        <tr className="border-b border-line">
                          <td colSpan={5} className="bg-bg px-4 py-3">
                            <pre className="whitespace-pre-wrap font-sans text-xs text-ink-soft">
                              {m.body || m.body_preview || "（无预览）"}
                            </pre>
                            {m.error && (
                              <p className="mt-2 text-xs text-red-600">
                                错误：{m.error}
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={page}
            total={total}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            unit="封"
          />
        </>
      )}

      {/* ========== Tab 2: 主动群发 ========== */}
      {canManageBroadcast && activeTab === "broadcast" && (
        <form
          onSubmit={handleBroadcast}
          className="mt-5 space-y-4 rounded-2xl border border-line bg-surface p-5"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ink">
                目标受众
              </label>
              <select
                value={audience}
                onChange={(e) =>
                  setAudience(
                    e.target.value as
                      | "project_buyers"
                      | "all_buyers"
                      | "all_users"
                  )
                }
                className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
              >
                <option value="project_buyers">特定项目的已购用户</option>
                <option value="all_buyers">全站所有已购用户</option>
                <option value="all_users">全站正常注册用户</option>
              </select>
            </div>

            {audience === "project_buyers" && (
              <div>
                <label className="block text-xs font-medium text-ink">
                  选择项目
                </label>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  required
                  className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
                >
                  <option value="">请选择项目...</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-line bg-bg px-4 py-2.5 text-xs text-ink-soft">
            预计触达人数：
            <strong className="mx-1 text-primary">
              {recipientCount === null ? "计算中..." : `${recipientCount} 人`}
            </strong>
            （已按邮箱去重，单次上限 500 人）
            {sampleEmails.length > 0 && (
              <span className="ml-2 text-muted">
                示例：{sampleEmails.slice(0, 3).join("、")}
                {sampleEmails.length > 3 ? " 等" : ""}
              </span>
            )}
          </div>

          {templates.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">快捷载入模板：</span>
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => applyTemplateToBroadcast(t)}
                  className="rounded-full border border-line bg-bg px-3 py-1 text-xs text-ink-soft hover:border-primary hover:text-primary"
                >
                  {t.name}
                </button>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-ink">
              邮件主题
            </label>
            <input
              type="text"
              required
              value={bcSubject}
              onChange={(e) => setBcSubject(e.target.value)}
              placeholder="例如：【{{siteName}}】你兑换的项目「{{projectTitle}}」已更新"
              className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-ink">邮件正文</label>
              <span className="text-[11px] text-muted">
                可用变量：<code>{"{{siteName}}"}</code>{" "}
                <code>{"{{projectTitle}}"}</code>{" "}
                <code>{"{{nickname}}"}</code> <code>{"{{email}}"}</code>
              </span>
            </div>
            <textarea
              rows={7}
              required
              value={bcBody}
              onChange={(e) => setBcBody(e.target.value)}
              placeholder="输入正文内容（发送时会自动渲染为品牌 HTML 卡片邮件）..."
              className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sendingBc || !recipientCount}
              className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-40"
            >
              {sendingBc ? "提交中..." : `📣 发起群发（${recipientCount ?? 0} 人）`}
            </button>
          </div>
        </form>
      )}

      {/* ========== Tab 3: 邮件模板 ========== */}
      {canManageBroadcast && activeTab === "templates" && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="text-xs font-semibold text-muted">
              已有模板（{templates.length}）
            </div>
            {templates.length === 0 ? (
              <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-muted">
                暂无邮件模板
              </div>
            ) : (
              templates.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl border border-line bg-surface p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-ink">{t.name}</div>
                      <div className="mt-0.5 text-xs text-muted">{t.subject}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => applyTemplateToBroadcast(t)}
                        className="font-medium text-primary hover:underline"
                      >
                        用于群发
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTpl(t);
                          setTplName(t.name);
                          setTplSubject(t.subject);
                          setTplBody(t.body);
                        }}
                        className="text-ink-soft hover:text-primary hover:underline"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTemplate(t)}
                        className="text-red-500 hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-xs text-ink-soft">
                    {t.body}
                  </p>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={saveTemplate}
            className="h-fit space-y-3 rounded-2xl border border-line bg-surface p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">
                {editingTpl ? `编辑模板：${editingTpl.name}` : "新建邮件模板"}
              </h2>
              {editingTpl && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTpl(null);
                    setTplName("");
                    setTplSubject("");
                    setTplBody("");
                  }}
                  className="text-xs text-muted hover:text-ink"
                >
                  取消编辑
                </button>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">
                模板名称
              </label>
              <input
                type="text"
                required
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="例如：毕业季 8 折促销通知"
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">
                邮件主题
              </label>
              <input
                type="text"
                required
                value={tplSubject}
                onChange={(e) => setTplSubject(e.target.value)}
                placeholder="支持 {{siteName}} / {{projectTitle}} / {{nickname}}"
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">
                邮件正文
              </label>
              <textarea
                rows={7}
                required
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                placeholder="输入模板正文..."
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingTpl}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-40"
              >
                {savingTpl
                  ? "保存中..."
                  : editingTpl
                    ? "保存修改"
                    : "创建模板"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
