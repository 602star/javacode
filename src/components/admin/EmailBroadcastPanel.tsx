"use client";

import { useEffect, useRef, useState } from "react";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import type { EmailPreviewPayload } from "@/components/admin/EmailPreviewModal";
import { EMAIL_THEME_META, type EmailTheme } from "@/lib/email-themes";

type TemplateRow = {
  id: number;
  name: string;
  subject: string;
  body: string;
  category?: string;
  theme?: string;
};

type UserOption = {
  id: number;
  email: string;
  nickname: string | null;
  created_at: string;
  marketing_opt_out?: number;
};

type RecipientPreview = {
  email: string;
  nickname: string;
};

const TEMPLATE_VARS = [
  { token: "{{nickname}}", label: "用户昵称" },
  { token: "{{siteName}}", label: "站点名" },
  { token: "{{projectTitle}}", label: "项目名" },
  { token: "{{email}}", label: "收件邮箱" },
  { token: "{{siteUrl}}", label: "站点网址" },
  { token: "{{date}}", label: "今日日期" },
];

export default function EmailBroadcastPanel({
  templates,
  bcSubject,
  setBcSubject,
  bcBody,
  setBcBody,
  bcTheme,
  setBcTheme,
  onApplyTemplate,
  onOpenPreview,
  onBroadcastCreated,
}: {
  templates: TemplateRow[];
  bcSubject: string;
  setBcSubject: (v: string) => void;
  bcBody: string;
  setBcBody: (v: string) => void;
  bcTheme: EmailTheme;
  setBcTheme: (v: EmailTheme) => void;
  onApplyTemplate: (t: TemplateRow) => void;
  onOpenPreview: (payload: EmailPreviewPayload) => void;
  onBroadcastCreated: (campaignId: number, msg: string) => void;
}) {
  const { toast, confirmDialog } = useAdminFeedback();
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  // 受众模式与精确条件
  const [audience, setAudience] = useState<
    "custom" | "project_buyers" | "all_buyers" | "non_buyers" | "all_users"
  >("project_buyers");
  const [projects, setProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);

  // 指定用户 / 手动邮箱（单选 & 多选）
  const [userSearch, setUserSearch] = useState("");
  const [userOptions, setUserOptions] = useState<UserOption[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<UserOption[]>([]);
  const [customEmailsText, setCustomEmailsText] = useState("");

  // 高级区间筛选
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [regFrom, setRegFrom] = useState("");
  const [regTo, setRegTo] = useState("");
  const [buyFrom, setBuyFrom] = useState("");
  const [buyTo, setBuyTo] = useState("");
  const [activityMode, setActivityMode] = useState<"" | "active_within" | "inactive_over">("");
  const [activityDays, setActivityDays] = useState(30);
  const [excludeEmails, setExcludeEmails] = useState<string[]>([]);
  const [showRecipients, setShowRecipients] = useState(false);

  // 预计受众统计
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [excludedOptOutCount, setExcludedOptOutCount] = useState(0);
  const [capped, setCapped] = useState(false);
  const [recipientsList, setRecipientsList] = useState<RecipientPreview[]>([]);
  const [resolvedProjectTitle, setResolvedProjectTitle] = useState("");

  // 发送策略：定时发送 / 节流 / 退订底栏
  const [sendMode, setSendMode] = useState<"now" | "schedule">("now");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [throttleMs, setThrottleMs] = useState(400);
  const [includeUnsubscribe, setIncludeUnsubscribe] = useState(true);
  const [sending, setSending] = useState(false);

  // 加载用户候选列表（仅 custom 模式下）
  useEffect(() => {
    if (audience !== "custom") return;
    let active = true;
    const timer = setTimeout(() => {
      fetch(`/api/admin/emails/broadcast?mode=users&userSearch=${encodeURIComponent(userSearch)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d?.users) setUserOptions(d.users);
        })
        .catch(() => {});
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [audience, userSearch]);

  // 实时计算预计触达人数与名单
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ audience });
      if (audience === "project_buyers" && selectedProjectIds.length > 0) {
        params.set("projectIds", selectedProjectIds.join(","));
      }
      if (audience === "custom") {
        if (selectedUsers.length > 0) {
          params.set("userIds", selectedUsers.map((u) => u.id).join(","));
        }
        if (customEmailsText.trim()) {
          params.set("customEmails", customEmailsText);
        }
      }
      if (regFrom) params.set("regFrom", regFrom);
      if (regTo) params.set("regTo", regTo);
      if (buyFrom) params.set("buyFrom", buyFrom);
      if (buyTo) params.set("buyTo", buyTo);
      if (activityMode && activityDays > 0) {
        params.set("activityMode", activityMode);
        params.set("activityDays", String(activityDays));
      }
      if (excludeEmails.length > 0) {
        params.set("excludeEmails", excludeEmails.join(","));
      }

      fetch(`/api/admin/emails/broadcast?${params.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active || !d) return;
          setRecipientCount(d.count ?? 0);
          setExcludedOptOutCount(d.excludedOptOutCount ?? 0);
          setCapped(Boolean(d.capped));
          setRecipientsList(d.recipients || []);
          setResolvedProjectTitle(d.projectTitle || "");
          if (d.projects) setProjects(d.projects);
        })
        .catch(() => {});
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    audience,
    selectedProjectIds,
    selectedUsers,
    customEmailsText,
    regFrom,
    regTo,
    buyFrom,
    buyTo,
    activityMode,
    activityDays,
    excludeEmails,
  ]);

  function toggleProject(id: string) {
    setSelectedProjectIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleUser(u: UserOption) {
    setSelectedUsers((prev) =>
      prev.some((x) => x.id === u.id) ? prev.filter((x) => x.id !== u.id) : [...prev, u]
    );
  }

  function insertVar(token: string) {
    const el = bodyRef.current;
    if (!el) {
      setBcBody(bcBody + token);
      return;
    }
    const start = el.selectionStart ?? bcBody.length;
    const end = el.selectionEnd ?? bcBody.length;
    const next = bcBody.slice(0, start) + token + bcBody.slice(end);
    setBcBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function openPreview() {
    const sample = recipientsList[0];
    onOpenPreview({
      subject: bcSubject,
      body: bcBody,
      theme: bcTheme,
      projectTitle: resolvedProjectTitle || undefined,
      email: sample?.email,
      nickname: sample?.nickname || undefined,
      includeUnsubscribe,
      allowTestSend: true,
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!recipientCount || recipientCount <= 0) {
      toast("当前筛选条件下没有可发送的收件人", "error");
      return;
    }
    let scheduledIso: string | null = null;
    if (sendMode === "schedule") {
      if (!scheduledLocal) {
        toast("请选择定时发送的日期和时间", "error");
        return;
      }
      const ms = new Date(scheduledLocal).getTime();
      if (!Number.isFinite(ms) || ms <= Date.now() + 30_000) {
        toast("定时时间需晚于当前时间至少 1 分钟", "error");
        return;
      }
      scheduledIso = new Date(ms).toISOString();
    }

    const ok = await confirmDialog({
      title: scheduledIso ? "确认预约定时群发" : "确认发起群发",
      message: `${scheduledIso ? `将于 ${new Date(scheduledIso).toLocaleString("zh-CN", { hour12: false })} 自动向` : "将立即按节流队列向"} ${recipientCount} 位收件人投递邮件。\n\n主题：${bcSubject}`,
      confirmText: scheduledIso ? "确认预约" : "确认群发",
    });
    if (!ok) return;

    setSending(true);
    try {
      const res = await fetch("/api/admin/emails/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audience,
          projectIds: selectedProjectIds,
          userIds: selectedUsers.map((u) => u.id),
          customEmails: customEmailsText,
          excludeEmails,
          regFrom,
          regTo,
          buyFrom,
          buyTo,
          activityMode,
          activityDays,
          subject: bcSubject,
          body: bcBody,
          scheduledAt: scheduledIso,
          throttleMs,
          includeUnsubscribe,
          theme: bcTheme,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(data.message || "群发批次已创建");
        onBroadcastCreated(data.campaignId, data.message || "群发批次已创建");
      } else {
        toast(data.error || "发起群发失败", "error");
      }
    } catch {
      toast("网络错误，发起群发失败", "error");
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-5 space-y-5 rounded-2xl border border-line bg-surface p-5"
    >
      {/* 1. 受众模式选择 */}
      <div>
        <label className="block text-xs font-semibold text-ink">1. 选择目标受众</label>
        <div className="mt-2 flex flex-wrap gap-2">
          {(
            [
              { key: "custom", label: "指定用户 / 邮箱（单选·多选）" },
              { key: "project_buyers", label: "特定项目已购用户（可多选项目）" },
              { key: "all_buyers", label: "全站已购用户" },
              { key: "non_buyers", label: "已注册未购潜客" },
              { key: "all_users", label: "全站活跃注册用户" },
            ] as const
          ).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setAudience(m.key)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                audience === m.key
                  ? "border-primary bg-primary text-white"
                  : "border-line bg-bg text-ink-soft hover:border-primary hover:text-primary"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1a. 指定用户 / 邮箱选择器 */}
      {audience === "custom" && (
        <div className="grid gap-4 rounded-xl border border-line bg-bg p-4 lg:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-ink">
              搜索并勾选站内用户（已选 {selectedUsers.length} 人）
            </label>
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="输入昵称或邮箱搜索..."
              className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
            />
            {selectedUsers.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedUsers.map((u) => (
                  <span
                    key={u.id}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] text-primary"
                  >
                    {u.nickname ? `${u.nickname} (${u.email})` : u.email}
                    <button
                      type="button"
                      onClick={() => toggleUser(u)}
                      className="ml-0.5 font-bold hover:text-red-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-line bg-surface divide-y divide-line">
              {userOptions.length === 0 ? (
                <div className="p-3 text-center text-xs text-muted">无匹配用户</div>
              ) : (
                userOptions.map((u) => {
                  const checked = selectedUsers.some((x) => x.id === u.id);
                  return (
                    <label
                      key={u.id}
                      className="flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-bg"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleUser(u)}
                        />
                        <span className="truncate font-mono text-ink">{u.email}</span>
                        {u.nickname && (
                          <span className="truncate text-muted">({u.nickname})</span>
                        )}
                      </span>
                      {u.marketing_opt_out ? (
                        <span className="shrink-0 text-[10px] text-amber-600">已退订</span>
                      ) : null}
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink">
              或直接输入 / 粘贴邮箱（单个或多个，支持换行、逗号或空格分隔）
            </label>
            <textarea
              rows={7}
              value={customEmailsText}
              onChange={(e) => setCustomEmailsText(e.target.value)}
              placeholder={"例如：\nalice@example.com\nbob@example.com, charlie@example.com"}
              className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink outline-none focus:border-primary"
            />
            <p className="mt-1 text-[11px] text-muted">
              自动去重并校验邮箱格式；若该邮箱已注册，发送时会自动代入用户昵称。
            </p>
          </div>
        </div>
      )}

      {/* 1b. 多选项目选择器 */}
      {audience === "project_buyers" && (
        <div className="rounded-xl border border-line bg-bg p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink">
              选择目标项目（可多选，已选 {selectedProjectIds.length} 个）
            </span>
            {selectedProjectIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedProjectIds([])}
                className="text-xs text-muted hover:text-primary"
              >
                清空已选
              </button>
            )}
          </div>
          <div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {projects.map((p) => {
              const active = selectedProjectIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toggleProject(p.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? "border-primary bg-primary/10 font-medium text-primary"
                      : "border-line bg-surface text-ink-soft hover:border-primary"
                  }`}
                >
                  {active ? "✓ " : ""}
                  {p.title}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 1c. 高级时间与活跃度区间筛选（非 custom 模式可用） */}
      {audience !== "custom" && (
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs font-medium text-primary hover:underline"
          >
            {showAdvanced ? "▾ 收起时间与活跃度区间筛选" : "▸ 展开时间与活跃度区间筛选（注册时间 / 购买时间 / 活跃度）"}
          </button>

          {showAdvanced && (
            <div className="mt-2.5 grid gap-3 rounded-xl border border-line bg-bg p-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium text-muted">注册时间区间</label>
                <div className="mt-1 flex items-center gap-1.5">
                  <input
                    type="date"
                    value={regFrom}
                    onChange={(e) => setRegFrom(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink"
                  />
                  <span className="text-xs text-muted">~</span>
                  <input
                    type="date"
                    value={regTo}
                    onChange={(e) => setRegTo(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink"
                  />
                </div>
              </div>

              {(audience === "project_buyers" || audience === "all_buyers") && (
                <div>
                  <label className="block text-[11px] font-medium text-muted">购买 / 兑换时间区间</label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      type="date"
                      value={buyFrom}
                      onChange={(e) => setBuyFrom(e.target.value)}
                      className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink"
                    />
                    <span className="text-xs text-muted">~</span>
                    <input
                      type="date"
                      value={buyTo}
                      onChange={(e) => setBuyTo(e.target.value)}
                      className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-muted">登录活跃度筛选</label>
                <div className="mt-1 flex items-center gap-1.5">
                  <select
                    value={activityMode}
                    onChange={(e) =>
                      setActivityMode(e.target.value as "" | "active_within" | "inactive_over")
                    }
                    className="rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink"
                  >
                    <option value="">不限制</option>
                    <option value="active_within">近 N 天登录过</option>
                    <option value="inactive_over">超 N 天未登录</option>
                  </select>
                  {activityMode && (
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={activityDays}
                      onChange={(e) => setActivityDays(Number(e.target.value))}
                      className="w-16 rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink"
                    />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 预计触达人数条 + 查看/排除名单 */}
      <div className="rounded-xl border border-line bg-bg px-4 py-2.5 text-xs text-ink-soft">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            预计触达人数：
            <strong className="mx-1 text-primary">
              {recipientCount === null ? "计算中..." : `${recipientCount} 人`}
            </strong>
            （已按邮箱去重，单次上限 500 人{capped ? "，已截断" : ""}）
            {excludedOptOutCount > 0 && (
              <span className="ml-2 text-amber-700">
                · 已自动过滤 {excludedOptOutCount} 位退订用户
              </span>
            )}
            {excludeEmails.length > 0 && (
              <span className="ml-2 text-muted">
                · 手动排除 {excludeEmails.length} 人
                <button
                  type="button"
                  onClick={() => setExcludeEmails([])}
                  className="ml-1 text-primary hover:underline"
                >
                  恢复
                </button>
              </span>
            )}
          </div>
          {recipientsList.length > 0 && (
            <button
              type="button"
              onClick={() => setShowRecipients((v) => !v)}
              className="font-medium text-primary hover:underline"
            >
              {showRecipients ? "收起名单" : `查看/排除名单 (${recipientsList.length})`}
            </button>
          )}
        </div>

        {showRecipients && recipientsList.length > 0 && (
          <div className="mt-2.5 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto border-t border-line pt-2.5">
            {recipientsList.map((r) => (
              <span
                key={r.email}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-ink"
              >
                {r.email}
                {r.nickname ? <span className="font-sans text-muted">({r.nickname})</span> : null}
                <button
                  type="button"
                  title="本次群发排除此邮箱"
                  onClick={() => setExcludeEmails((prev) => [...prev, r.email])}
                  className="ml-0.5 text-muted hover:text-red-500"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 2. 邮件内容编辑 */}
      {templates.filter((t) => (t.category || "marketing") === "marketing").length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">快捷载入营销模板：</span>
          {templates
            .filter((t) => (t.category || "marketing") === "marketing")
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onApplyTemplate(t)}
                className="rounded-full border border-line bg-bg px-3 py-1 text-xs text-ink-soft hover:border-primary hover:text-primary"
              >
                {t.name}
              </button>
            ))}
        </div>
      )}

      {/* HTML 邮件皮肤选择 */}
      <div>
        <label className="block text-xs font-medium text-ink">HTML 邮件视觉皮肤</label>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {EMAIL_THEME_META.map((th) => (
            <button
              key={th.key}
              type="button"
              onClick={() => setBcTheme(th.key)}
              title={th.desc}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                bcTheme === th.key
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-line bg-bg text-ink-soft hover:border-primary"
              }`}
            >
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: th.swatch }}
              />
              {th.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-ink">邮件主题</label>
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
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted">一键插入变量：</span>
            {TEMPLATE_VARS.map((v) => (
              <button
                key={v.token}
                type="button"
                onClick={() => insertVar(v.token)}
                title={v.label}
                className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[11px] text-ink-soft hover:border-primary hover:text-primary"
              >
                {v.token}
              </button>
            ))}
          </div>
        </div>
        <textarea
          ref={bodyRef}
          rows={7}
          required
          value={bcBody}
          onChange={(e) => setBcBody(e.target.value)}
          placeholder={"支持轻量排版：**加粗**、- 列表项；独占一行写 [立即查看](https://...) 会自动渲染为橙色按钮"}
          className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
        />
        <p className="mt-1 text-[11px] text-muted">
          排版提示：支持 <code>**加粗**</code>、<code>- 列表</code>、独占一行{" "}
          <code>[按钮文案](https://...)</code> 自动渲染为醒目行动按钮。
        </p>
      </div>

      {/* 3. 发送策略（立即 / 定时、节流、退订底栏） */}
      <div className="grid gap-4 rounded-xl border border-line bg-bg p-4 sm:grid-cols-3">
        <div>
          <label className="block text-xs font-medium text-ink">发送时机</label>
          <div className="mt-1.5 flex gap-2">
            <button
              type="button"
              onClick={() => setSendMode("now")}
              className={`rounded-lg border px-3 py-1.5 text-xs ${
                sendMode === "now"
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-line bg-surface text-muted"
              }`}
            >
              立即发送
            </button>
            <button
              type="button"
              onClick={() => setSendMode("schedule")}
              className={`rounded-lg border px-3 py-1.5 text-xs ${
                sendMode === "schedule"
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-line bg-surface text-muted"
              }`}
            >
              定时发送
            </button>
          </div>
          {sendMode === "schedule" && (
            <input
              type="datetime-local"
              value={scheduledLocal}
              onChange={(e) => setScheduledLocal(e.target.value)}
              className="mt-2 w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
            />
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-ink">SMTP 速率节流（防频控封号）</label>
          <select
            value={throttleMs}
            onChange={(e) => setThrottleMs(Number(e.target.value))}
            className="mt-1.5 w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
          >
            <option value={300}>较快（每封间隔 300ms）</option>
            <option value={400}>稳健（每封间隔 400ms，推荐）</option>
            <option value={800}>保守（每封间隔 800ms，QQ/163 推荐）</option>
            <option value={1500}>极缓（每封间隔 1.5s）</option>
          </select>
        </div>

        <div className="flex items-start pt-1">
          <label className="flex cursor-pointer items-start gap-2 text-xs text-ink-soft">
            <input
              type="checkbox"
              checked={includeUnsubscribe}
              onChange={(e) => setIncludeUnsubscribe(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <strong className="text-ink">底部附带「一键退订」链接</strong>
              <span className="mt-0.5 block text-[11px] text-muted">
                退订用户将自动从后续群发排除，不影响交付与找回密码邮件
              </span>
            </span>
          </label>
        </div>
      </div>

      {/* 操作栏 */}
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={openPreview}
          className="rounded-lg border border-line bg-bg px-4 py-2 text-sm font-medium text-ink-soft hover:border-primary hover:text-primary"
        >
          👁️ 预览 & 测试发送
        </button>
        <button
          type="submit"
          disabled={sending || !recipientCount}
          className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-40"
        >
          {sending
            ? "提交中..."
            : sendMode === "schedule"
              ? `⏰ 预约定时群发（${recipientCount ?? 0} 人）`
              : `📣 发起群发（${recipientCount ?? 0} 人）`}
        </button>
      </div>
    </form>
  );
}
