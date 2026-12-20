"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";
import AdminPagination from "@/components/admin/AdminPagination";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import EmailPreviewModal, {
  type EmailPreviewPayload,
} from "@/components/admin/EmailPreviewModal";
import EmailBroadcastPanel from "@/components/admin/EmailBroadcastPanel";
import EmailCampaignsPanel from "@/components/admin/EmailCampaignsPanel";
import {
  EMAIL_THEME_META,
  normalizeEmailTheme,
  type EmailTheme,
  type TemplateCategory,
} from "@/lib/email-themes";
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
  kind?: string;
  campaign_id?: number | null;
  scheduled_at?: string | null;
  error: string | null;
  created_at: string;
  sent_at: string | null;
};

type TemplateRow = {
  id: number;
  code?: string | null;
  name: string;
  category?: TemplateCategory;
  theme?: EmailTheme;
  is_system?: number;
  variables_hint?: string | null;
  subject: string;
  body: string;
  created_at: string;
  updated_at: string;
};

const CATEGORY_META: Record<TemplateCategory, { label: string; cls: string }> = {
  system: { label: "🔒 系统事务", cls: "bg-slate-100 text-slate-700" },
  marketing: { label: "📣 营销运营", cls: "bg-primary/10 text-primary" },
  alert: { label: "🚨 告警推送", cls: "bg-red-100 text-red-700" },
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  sent: { label: "已发送", cls: "bg-success/10 text-success" },
  pending: { label: "待发送", cls: "bg-blue-100 text-blue-700" },
  skipped: { label: "未配置SMTP", cls: "bg-amber-100 text-amber-700" },
  failed: { label: "发送失败", cls: "bg-red-100 text-red-600" },
  cancelled: { label: "已取消", cls: "bg-line text-muted" },
};

const KIND_META: Record<string, { label: string; cls: string }> = {
  system: { label: "系统事务", cls: "bg-bg text-muted border border-line" },
  broadcast: { label: "主动群发", cls: "bg-primary/10 text-primary" },
  test: { label: "测试邮件", cls: "bg-indigo-100 text-indigo-700" },
};

const TEMPLATE_VARS = [
  "{{nickname}}",
  "{{siteName}}",
  "{{projectTitle}}",
  "{{email}}",
  "{{siteUrl}}",
  "{{date}}",
];

export default function EmailsTable({ role = "support" }: { role?: string }) {
  const { toast, confirmDialog } = useAdminFeedback();
  const canManageBroadcast = role !== "support";
  const isSuper = role === "super";
  const [activeTab, setActiveTab] = useState<
    "outbox" | "broadcast" | "campaigns" | "templates"
  >("outbox");

  // 发件箱状态
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [filter, setFilter] = useState(() => readUrlParam("status"));
  const [kindFilter, setKindFilter] = useState(() => readUrlParam("kind"));
  const [campaignIdFilter, setCampaignIdFilter] = useState(() =>
    readUrlParam("campaignId")
  );
  const [searchInput, setSearchInput] = useState(() => readUrlParam("q"));
  const [q, setQ] = useState(() => readUrlParam("q"));
  const [from, setFrom] = useState(() => readUrlParam("from"));
  const [to, setTo] = useState(() => readUrlParam("to"));
  const [page, setPage] = useState(() => readUrlInt("page", 1));
  const [pageSize, setPageSize] = useState(() => readUrlInt("pageSize", 20));
  const [total, setTotal] = useState(0);

  useSyncUrlParams({
    status: filter,
    kind: kindFilter,
    campaignId: campaignIdFilter,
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

  // 预览弹窗（发件箱 / 群发 / 模板共用）
  const [previewPayload, setPreviewPayload] = useState<EmailPreviewPayload | null>(
    null
  );

  // 模板管理状态
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [tplCatFilter, setTplCatFilter] = useState<"" | TemplateCategory>("");
  const [editingTpl, setEditingTpl] = useState<TemplateRow | null>(null);
  const [tplName, setTplName] = useState("");
  const [tplSubject, setTplSubject] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [tplTheme, setTplTheme] = useState<EmailTheme>("brand");
  const [savingTpl, setSavingTpl] = useState(false);
  const tplBodyRef = useRef<HTMLTextAreaElement | null>(null);

  // 群发主题、正文与皮肤（保留切换标签不丢失）
  const [bcSubject, setBcSubject] = useState("");
  const [bcBody, setBcBody] = useState("");
  const [bcTheme, setBcTheme] = useState<EmailTheme>("brand");

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (filter) params.set("status", filter);
      if (kindFilter) params.set("kind", kindFilter);
      if (campaignIdFilter) params.set("campaignId", campaignIdFilter);
      if (q) params.set("q", q);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      const res = await fetch(`/api/admin/emails?${params.toString()}`);
      return await res.json();
    },
    [filter, kindFilter, campaignIdFilter, q, from, to, page, pageSize],
    (data: { emails?: unknown[]; total?: number; configured?: boolean }) => {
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

  function exportOutboxCsv() {
    const params = new URLSearchParams({ export: "csv" });
    if (filter) params.set("status", filter);
    if (kindFilter) params.set("kind", kindFilter);
    if (campaignIdFilter) params.set("campaignId", campaignIdFilter);
    if (q) params.set("q", q);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const a = document.createElement("a");
    a.href = `/api/admin/emails?${params.toString()}`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function openOutboxHtmlPreview(m: EmailRow) {
    try {
      const res = await fetch(`/api/admin/emails?previewId=${m.id}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.html) {
        setPreviewPayload({
          subject: data.subject || m.subject,
          body: data.body || m.body_preview || "",
          preloadedHtml: data.html,
          allowTestSend: false,
        });
      } else {
        toast(data.error || "加载 HTML 预览失败", "error");
      }
    } catch {
      toast("网络错误，无法加载预览", "error");
    }
  }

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
          theme: tplTheme,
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
        setTplTheme("brand");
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

  async function resetTemplate(t: TemplateRow) {
    const ok = await confirmDialog({
      title: "恢复出厂默认模板",
      message: `确定将内置模板「${t.name}」恢复为出厂默认文案与皮肤？`,
      confirmText: "恢复默认",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/emails/templates/${t.id}`, {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      toast(data.message || "已恢复默认模板");
      setEditingTpl(null);
      setTplName("");
      setTplSubject("");
      setTplBody("");
      setTplTheme("brand");
      await loadTemplates();
    } else {
      toast(data.error || "恢复默认失败", "error");
    }
  }

  function applyTemplateToBroadcast(t: {
    name: string;
    subject: string;
    body: string;
    theme?: string;
  }) {
    setBcSubject(t.subject);
    setBcBody(t.body);
    if (t.theme) setBcTheme(normalizeEmailTheme(t.theme, "brand"));
    setActiveTab("broadcast");
    setNotice({ ok: true, text: `已载入模板「${t.name}」，可预览测试或修改后群发` });
  }

  function insertTplVar(token: string) {
    const el = tplBodyRef.current;
    if (!el) {
      setTplBody((prev) => prev + token);
      return;
    }
    const start = el.selectionStart ?? tplBody.length;
    const end = el.selectionEnd ?? tplBody.length;
    const next = tplBody.slice(0, start) + token + tplBody.slice(end);
    setTplBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  const filteredTemplates = tplCatFilter
    ? templates.filter((t) => (t.category || "marketing") === tplCatFilter)
    : templates;
  const activeVars = editingTpl?.variables_hint
    ? editingTpl.variables_hint
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : TEMPLATE_VARS;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            邮件中心
          </h1>
          <p className="mt-1 text-sm text-muted">
            发件箱追踪、精准受众群发（支持单选/多选/区间/定时/节流/退订）与可视化邮件模板
          </p>
        </div>
        {activeTab === "outbox" && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportOutboxCsv}
              className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
            >
              导出 CSV
            </button>
            {configured && (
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
        )}
      </div>

      {/* 顶部功能 Tab */}
      <div className="mt-5 flex flex-wrap gap-1 border-b border-line">
        {[
          { key: "outbox", label: `发件箱 (${total})` },
          ...(canManageBroadcast
            ? [
                { key: "broadcast", label: "📣 主动群发" },
                { key: "campaigns", label: "📊 群发批次" },
                { key: "templates", label: "📝 邮件模板" },
              ]
            : []),
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setActiveTab(
                t.key as "outbox" | "broadcast" | "campaigns" | "templates"
              );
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
                href="/admin/settings#mail"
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
              {["", "sent", "pending", "skipped", "failed", "cancelled"].map((s) => (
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

              <span className="ml-2 text-xs text-muted">类型：</span>
              {[
                { k: "", label: "全部" },
                { k: "system", label: "系统事务" },
                { k: "broadcast", label: "主动群发" },
                { k: "test", label: "测试邮件" },
              ].map((item) => (
                <button
                  key={item.k || "all-kind"}
                  onClick={() => {
                    setKindFilter(item.k);
                    setPage(1);
                  }}
                  className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
                    kindFilter === item.k
                      ? "bg-ink text-surface"
                      : "border border-line bg-bg text-ink-soft hover:border-primary"
                  }`}
                >
                  {item.label}
                </button>
              ))}

              {campaignIdFilter && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                  批次 #{campaignIdFilter}
                  <button
                    type="button"
                    onClick={() => {
                      setCampaignIdFilter("");
                      setPage(1);
                    }}
                    className="ml-0.5 hover:text-red-600"
                  >
                    ×
                  </button>
                </span>
              )}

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
                {(filter || kindFilter || campaignIdFilter || q || from || to) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter("");
                      setKindFilter("");
                      setCampaignIdFilter("");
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
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-4 py-3 font-medium">收件人</th>
                  <th className="px-4 py-3 font-medium">主题</th>
                  <th className="px-4 py-3 font-medium">类型</th>
                  <th className="px-4 py-3 font-medium">状态</th>
                  <th className="px-4 py-3 font-medium">创建时间</th>
                  <th className="px-4 py-3 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-muted">
                      加载中...
                    </td>
                  </tr>
                ) : emails.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-muted">
                      暂无邮件
                    </td>
                  </tr>
                ) : (
                  emails.map((m) => {
                    const km = KIND_META[m.kind || "system"] || KIND_META.system;
                    return (
                      <Fragment key={m.id}>
                        <tr className="border-b border-line">
                          <td className="px-4 py-3 text-ink">{m.recipient}</td>
                          <td className="px-4 py-3 text-ink-soft">
                            <div>{m.subject}</div>
                            {m.campaign_id ? (
                              <span className="text-[11px] text-muted">
                                批次 #{m.campaign_id}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${km.cls}`}
                            >
                              {km.label}
                            </span>
                          </td>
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
                                {expanded === m.id ? "收起" : "摘要"}
                              </button>
                              <button
                                type="button"
                                onClick={() => void openOutboxHtmlPreview(m)}
                                className="text-xs text-ink-soft hover:text-primary hover:underline"
                              >
                                HTML预览
                              </button>
                              {m.status !== "sent" && m.status !== "cancelled" && (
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
                            <td colSpan={6} className="bg-bg px-4 py-3">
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
                    );
                  })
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
        <EmailBroadcastPanel
          templates={templates}
          bcSubject={bcSubject}
          setBcSubject={setBcSubject}
          bcBody={bcBody}
          setBcBody={setBcBody}
          bcTheme={bcTheme}
          setBcTheme={setBcTheme}
          onApplyTemplate={applyTemplateToBroadcast}
          onOpenPreview={(p) => setPreviewPayload(p)}
          onBroadcastCreated={(_cid, msg) => {
            setNotice({ ok: true, text: msg });
            setActiveTab("campaigns");
          }}
        />
      )}

      {/* ========== Tab 3: 群发批次 ========== */}
      {canManageBroadcast && activeTab === "campaigns" && (
        <EmailCampaignsPanel
          onInspectOutbox={(cid) => {
            setCampaignIdFilter(String(cid));
            setKindFilter("broadcast");
            setFilter("");
            setPage(1);
            setActiveTab("outbox");
          }}
        />
      )}

      {/* ========== Tab 4: 邮件模板 ========== */}
      {canManageBroadcast && activeTab === "templates" && (
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { k: "", label: `全部 (${templates.length})` },
                    {
                      k: "system",
                      label: `🔒 系统事务 (${templates.filter((t) => t.category === "system").length})`,
                    },
                    {
                      k: "marketing",
                      label: `📣 营销运营 (${templates.filter((t) => (t.category || "marketing") === "marketing").length})`,
                    },
                    {
                      k: "alert",
                      label: `🚨 告警推送 (${templates.filter((t) => t.category === "alert").length})`,
                    },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.k || "all-tpl"}
                    type="button"
                    onClick={() => setTplCatFilter(c.k)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      tplCatFilter === c.k
                        ? "bg-primary text-white"
                        : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              {filteredTemplates.length === 0 ? (
                <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-muted">
                  该分类下暂无模板
                </div>
              ) : (
                filteredTemplates.map((t) => {
                  const cat = (t.category || "marketing") as TemplateCategory;
                  const cm = CATEGORY_META[cat] || CATEGORY_META.marketing;
                  const th =
                    EMAIL_THEME_META.find((x) => x.key === (t.theme || "brand")) ||
                    EMAIL_THEME_META[0];
                  return (
                    <div
                      key={t.id}
                      className="rounded-2xl border border-line bg-surface p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-ink">{t.name}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${cm.cls}`}>
                              {cm.label}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-bg px-2 py-0.5 text-[10px] text-muted">
                              <span
                                className="inline-block h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: th.swatch }}
                              />
                              {th.label}
                            </span>
                          </div>
                          <div className="mt-1 truncate text-xs text-muted">
                            {t.subject}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewPayload({
                                subject: t.subject,
                                body: t.body,
                                theme: normalizeEmailTheme(t.theme, "brand"),
                                category: cat,
                                includeUnsubscribe: cat === "marketing",
                                allowTestSend: true,
                              })
                            }
                            className="text-ink-soft hover:text-primary hover:underline"
                          >
                            预览/测试
                          </button>
                          {cat === "marketing" && (
                            <button
                              type="button"
                              onClick={() => applyTemplateToBroadcast(t)}
                              className="font-medium text-primary hover:underline"
                            >
                              用于群发
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTpl(t);
                              setTplName(t.name);
                              setTplSubject(t.subject);
                              setTplBody(t.body);
                              setTplTheme(normalizeEmailTheme(t.theme, "brand"));
                            }}
                            className="text-ink-soft hover:text-primary hover:underline"
                          >
                            编辑
                          </button>
                          {t.code && (
                            <button
                              type="button"
                              onClick={() => void resetTemplate(t)}
                              className="text-amber-700 hover:underline"
                            >
                              恢复默认
                            </button>
                          )}
                          {!t.is_system && (
                            <button
                              type="button"
                              onClick={() => deleteTemplate(t)}
                              className="text-red-500 hover:underline"
                            >
                              删除
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-xs text-ink-soft">
                        {t.body}
                      </p>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={saveTemplate}
              className="sticky top-4 h-fit space-y-3 rounded-2xl border border-line bg-surface p-5"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">
                  {editingTpl ? `编辑模板：${editingTpl.name}` : "新建营销邮件模板"}
                </h2>
                {editingTpl && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTpl(null);
                      setTplName("");
                      setTplSubject("");
                      setTplBody("");
                      setTplTheme("brand");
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
                  HTML 视觉皮肤
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {EMAIL_THEME_META.map((th) => (
                    <button
                      key={th.key}
                      type="button"
                      onClick={() => setTplTheme(th.key)}
                      title={th.desc}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                        tplTheme === th.key
                          ? "border-primary bg-primary/10 font-medium text-primary"
                          : "border-line bg-bg text-ink-soft hover:border-primary"
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: th.swatch }}
                      />
                      {th.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink">
                  邮件主题 / 推送标题
                </label>
                <input
                  type="text"
                  required
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                  placeholder="支持变量占位符，例如 【{{siteName}}】..."
                  className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
                />
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <label className="text-xs font-medium text-ink">正文内容</label>
                  <div className="flex flex-wrap gap-1">
                    {activeVars.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => insertTplVar(v)}
                        className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] text-ink-soft hover:border-primary hover:text-primary"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={tplBodyRef}
                  rows={8}
                  required
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  placeholder="支持 **加粗**、- 列表项、独占一行 [按钮文案](https://...) 渲染为按钮"
                  className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
                />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={!tplSubject.trim() && !tplBody.trim()}
                  onClick={() =>
                    setPreviewPayload({
                      subject: tplSubject,
                      body: tplBody,
                      theme: tplTheme,
                      category: (editingTpl?.category || "marketing") as TemplateCategory,
                      includeUnsubscribe: (editingTpl?.category || "marketing") === "marketing",
                      allowTestSend: true,
                    })
                  }
                  className="rounded-lg border border-line bg-bg px-3.5 py-2 text-xs font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-40"
                >
                  👁️ 预览 & 测试发送
                </button>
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

      {/* 全局 HTML 预览与测试发送弹窗 */}
      <EmailPreviewModal
        payload={previewPayload}
        onClose={() => setPreviewPayload(null)}
      />
    </div>
  );
}
