"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import CopyButton from "@/components/CopyButton";
import DateRangeFilter from "@/components/admin/DateRangeFilter";
import ProjectPicker, {
  type PickerCategory,
  type PickerProject,
} from "@/components/admin/ProjectPicker";

type GrantRow = {
  id: number;
  token: string;
  project_id: string;
  project_title: string | null;
  user_email: string | null;
  code: string | null;
  source: string;
  created_at: string;
  expires_at: string | null;
  max_downloads: number;
  download_count: number;
  revoked: number;
  last_download_at: string | null;
  status: "active" | "revoked" | "expired" | "exhausted";
};

type RenewalRow = {
  id: number;
  grant_id: number;
  project_id: string;
  project_title: string | null;
  user_email: string | null;
  contact: string | null;
  reason: string;
  status: string;
  created_at: string;
};

const PAGE_SIZE = 20;

const STATUS_LABEL: Record<string, string> = {
  active: "有效",
  revoked: "已撤销",
  expired: "已过期",
  exhausted: "次数用尽",
};

const STATUS_CLS: Record<string, string> = {
  active: "bg-success/10 text-success",
  revoked: "bg-red-100 text-red-600",
  expired: "bg-amber-100 text-amber-700",
  exhausted: "bg-amber-100 text-amber-700",
};

export default function GrantsManager({
  initialQuery = "",
  initialStatus = "",
}: {
  initialQuery?: string;
  initialStatus?: string;
}) {
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [status, setStatus] = useState(initialStatus);
  const [projectId, setProjectId] = useState("");
  const [source, setSource] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [projects, setProjects] = useState<PickerProject[]>([]);
  const [categories, setCategories] = useState<PickerCategory[]>([]);
  const [renewals, setRenewals] = useState<RenewalRow[]>([]);
  const [handlingRenewalId, setHandlingRenewalId] = useState<number | null>(null);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueProject, setIssueProject] = useState("");
  const [issueEmail, setIssueEmail] = useState("");
  const [issueExpire, setIssueExpire] = useState("");
  const [issueMax, setIssueMax] = useState("");
  const [issueSendMail, setIssueSendMail] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [issuedResult, setIssuedResult] = useState<{
    downloadUrlAbsolute: string;
    boundEmail: string | null;
    mailStatus: string;
  } | null>(null);
  const [issueError, setIssueError] = useState("");

  useFetchOnMount(
    async () => {
      const [pRes, cRes] = await Promise.all([
        fetch("/api/admin/projects"),
        fetch("/api/admin/categories"),
      ]);
      const [pData, cData] = await Promise.all([pRes.json(), cRes.json()]);
      return {
        projects: (pData.projects as PickerProject[]) || [],
        categories: (cData.categories as PickerCategory[]) || [],
      };
    },
    [],
    (data: { projects: PickerProject[]; categories: PickerCategory[] }) => {
      setProjects(data.projects);
      setCategories(data.categories);
    }
  );
  const { refresh: loadRenewals } = useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/renewals?status=pending");
      return await res.json();
    },
    [],
    (data: { renewals?: RenewalRow[] }) => setRenewals(data.renewals || [])
  );

  async function handleRenewal(r: RenewalRow, decision: "approve" | "reject") {
    let days = 30;
    let adminNote: string | undefined;
    if (decision === "approve") {
      const input = prompt(
        `同意「${r.project_title ?? r.project_id}」的续期申请，请输入延长天数（默认 30 天，同时重置下载次数）：`,
        "30"
      );
      if (input === null) return;
      const parsed = Math.floor(Number(input.trim()));
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 3650) {
        alert("请输入 1 ~ 3650 之间的正整数天数");
        return;
      }
      days = parsed;
    } else {
      const reason = prompt(
        `确定拒绝「${r.project_title ?? r.project_id}」的续期申请？可填写拒绝理由（将展示给买家并邮件通知）：`,
        ""
      );
      if (reason === null) return;
      adminNote = reason.trim() || undefined;
    }
    setHandlingRenewalId(r.id);
    try {
      const res = await fetch(`/api/admin/renewals/${r.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, days, adminNote }),
      });
      if (res.ok) {
        loadRenewals();
        load();
      } else {
        const d = await res.json().catch(() => ({}));
        alert(d.error || "处理失败");
      }
    } finally {
      setHandlingRenewalId(null);
    }
  }

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (projectId) params.set("projectId", projectId);
      if (source) params.set("source", source);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (query) params.set("q", query);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/grants?${params.toString()}`);
      return await res.json();
    },
    [status, projectId, source, from, to, query, page],
    (data: { grants?: unknown[]; total?: number }) => {
      setGrants((data.grants as GrantRow[]) || []);
      setTotal(data.total || 0);
    }
  );

  async function act(g: GrantRow, action: string, extra?: object) {
    const label =
      action === "revoke"
        ? "撤销"
        : action === "restore"
          ? "恢复"
          : action === "reset_count"
            ? "重置下载次数"
            : "延长 30 天";
    if (!confirm(`确定对「${g.project_title ?? g.project_id}」的凭证执行「${label}」？`))
      return;

    const res = await fetch(`/api/admin/grants/${g.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "操作失败，请重试");
      return;
    }
    load();
  }

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  async function handleIssue(e: React.FormEvent) {
    e.preventDefault();
    if (!issueProject) return;
    setIssuing(true);
    setIssueError("");
    setIssuedResult(null);
    try {
      const res = await fetch("/api/admin/grants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: issueProject,
          userEmail: issueEmail.trim() || undefined,
          expireDays: issueExpire === "" ? null : Number(issueExpire),
          maxDownloads: issueMax === "" ? null : Number(issueMax),
          sendEmail: Boolean(issueEmail.trim() && issueSendMail),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setIssuedResult({
          downloadUrlAbsolute: data.downloadUrlAbsolute,
          boundEmail: data.boundUser?.email ?? null,
          mailStatus: data.mailStatus ?? "none",
        });
        setPage(1);
        load();
      } else {
        setIssueError(data.error || "发放失败");
      }
    } catch {
      setIssueError("网络错误，发放失败");
    } finally {
      setIssuing(false);
    }
  }

  return (
    <div>
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            交付凭证
          </h1>
          <p className="mt-1 text-sm text-muted">
            共 {total} 条。用户下载走凭证链接，可在此撤销 / 延期 / 重置次数。
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(q.trim());
          }}
          className="flex items-center gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索项目 / 邮箱 / 兑换码"
            aria-label="搜索交付凭证"
            className="w-56 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="submit"
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            搜索
          </button>
          <button
            type="button"
            onClick={() => {
              setIssueOpen((v) => !v);
              setIssueError("");
              setIssuedResult(null);
            }}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            {issueOpen ? "收起发放" : "+ 手动发放"}
          </button>
        </form>
      </div>

      {renewals.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50/70 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-amber-900">
              🔔 待处理的凭证续期 / 重置申请（{renewals.length}）
            </h2>
          </div>
          <div className="mt-3 space-y-2">
            {renewals.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-surface px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-ink">
                    {r.project_title ?? r.project_id}{" "}
                    <span className="font-normal text-muted">
                      · {r.user_email || r.contact || "访客"} · {r.created_at}
                    </span>
                  </div>
                  <p className="mt-0.5 text-ink-soft">原因：{r.reason}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={handlingRenewalId === r.id}
                    onClick={() => handleRenewal(r, "approve")}
                    className="rounded-md bg-success px-3 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-40"
                  >
                    同意并延期 30 天
                  </button>
                  <button
                    type="button"
                    disabled={handlingRenewalId === r.id}
                    onClick={() => handleRenewal(r, "reject")}
                    className="rounded-md border border-line px-2.5 py-1 text-red-500 hover:border-red-300 disabled:opacity-40"
                  >
                    拒绝
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {issueOpen && (
        <div className="mt-4 rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-medium text-ink">手动发放交付凭证</h2>
          <p className="mt-1 text-xs text-muted">
            适用于微信直购、售后补发或内测赠送；留空有效期/次数时自动继承项目或站点默认策略。
          </p>
          <form onSubmit={handleIssue} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <ProjectPicker
              projects={projects}
              categories={categories}
              value={issueProject}
              onChange={setIssueProject}
              placeholder="选择项目（必填，支持搜索/分类/标签）"
              allowAll={false}
            />
            <input
              type="email"
              value={issueEmail}
              onChange={(e) => setIssueEmail(e.target.value)}
              placeholder="用户邮箱（选填，已注册自动绑定）"
              className="rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
            />
            <input
              type="number"
              min={0}
              value={issueExpire}
              onChange={(e) => setIssueExpire(e.target.value)}
              placeholder="有效天数（留空默认，0=永久）"
              className="rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
            />
            <input
              type="number"
              min={0}
              value={issueMax}
              onChange={(e) => setIssueMax(e.target.value)}
              placeholder="下载上限（留空默认，0=不限）"
              className="rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
            />
            <div className="flex items-center justify-between gap-3 sm:col-span-2 lg:col-span-4">
              <label className="flex items-center gap-2 text-xs text-ink-soft">
                <input
                  type="checkbox"
                  checked={issueSendMail}
                  onChange={(e) => setIssueSendMail(e.target.checked)}
                />
                填写邮箱时自动发送交付邮件
              </label>
              <button
                type="submit"
                disabled={issuing || !issueProject}
                className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
              >
                {issuing ? "发放中..." : "生成凭证"}
              </button>
            </div>
          </form>

          {issueError && (
            <p className="mt-3 text-xs text-red-600">{issueError}</p>
          )}
          {issuedResult && (
            <div className="mt-3 rounded-xl border border-success/30 bg-success/5 p-3 text-xs text-ink">
              <div className="font-semibold text-success">
                ✅ 凭证已发放
                {issuedResult.boundEmail ? `（已自动绑定账号 ${issuedResult.boundEmail}）` : "（访客直连凭证）"}
                {issuedResult.mailStatus === "sent" && " · 交付邮件已发送"}
                {issuedResult.mailStatus === "skipped" && " · SMTP 未配置，未发邮件"}
                {issuedResult.mailStatus === "failed" && " · 邮件发送失败"}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="break-all rounded bg-surface px-2 py-1 font-mono text-[11px]">
                  {issuedResult.downloadUrlAbsolute}
                </code>
                <CopyButton text={issuedResult.downloadUrlAbsolute} label="复制链接" />
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">状态：</span>
        {["", "active", "expired", "exhausted", "revoked"].map((s) => (
          <button
            key={s || "all"}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              status === s
                ? "bg-primary text-white"
                : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            {s === "" ? "全部" : STATUS_LABEL[s]}
          </button>
        ))}

        <select
          value={projectId}
          onChange={(e) => {
            setProjectId(e.target.value);
            setPage(1);
          }}
          aria-label="按项目筛选"
          className="ml-1 max-w-[220px] rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink outline-none focus:border-primary"
        >
          <option value="">全部项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>

        <select
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setPage(1);
          }}
          aria-label="按来源筛选"
          className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink outline-none focus:border-primary"
        >
          <option value="">全部来源</option>
          <option value="redeem">兑换码核销</option>
          <option value="manual">后台手动发放</option>
        </select>

        {(status || projectId || source || from || to || query) && (
          <button
            type="button"
            onClick={() => {
              setStatus("");
              setProjectId("");
              setSource("");
              setFrom("");
              setTo("");
              setQ("");
              setQuery("");
              setPage(1);
            }}
            className="ml-auto rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:border-primary hover:text-primary"
          >
            重置筛选
          </button>
        )}
      </div>

      <div className="mt-2.5">
        <DateRangeFilter
          label="创建时间："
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
        <table className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">归属</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">下载</th>
              <th className="px-4 py-3 font-medium">有效期</th>
              <th className="px-4 py-3 font-medium">创建</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : grants.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  暂无凭证
                </td>
              </tr>
            ) : (
              grants.map((g) => (
                <tr key={g.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">
                      {g.project_title ?? g.project_id}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted">
                      {g.token.slice(0, 12)}…
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {g.user_email ? (
                      <span className="text-ink">{g.user_email}</span>
                    ) : (
                      <span className="text-muted">访客（cookie）</span>
                    )}
                    {g.code && (
                      <div className="mt-0.5 font-mono text-[11px] text-muted">
                        {g.code}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_CLS[g.status]}`}
                    >
                      {STATUS_LABEL[g.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    {g.download_count}
                    {g.max_downloads > 0 ? ` / ${g.max_downloads}` : ""}
                    {g.last_download_at && (
                      <div className="mt-0.5 text-[11px] text-muted">
                        最近 {g.last_download_at}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {g.expires_at || "永久"}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {g.created_at}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {g.revoked ? (
                        <button
                          onClick={() => act(g, "restore")}
                          className="text-sm text-success hover:underline"
                        >
                          恢复
                        </button>
                      ) : (
                        <button
                          onClick={() => act(g, "revoke")}
                          className="text-sm text-red-500 hover:underline"
                        >
                          撤销
                        </button>
                      )}
                      <button
                        onClick={() => act(g, "extend", { days: 30 })}
                        className="text-sm text-primary hover:underline"
                      >
                        延期30天
                      </button>
                      <button
                        onClick={() => act(g, "reset_count")}
                        className="text-sm text-ink-soft hover:underline"
                      >
                        重置次数
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <button
            onClick={() => setPage((p) => Math.max(p - 1, 1))}
            disabled={page <= 1}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            上一页
          </button>
          <span className="text-muted">
            第 {page} / {totalPages} 页
          </span>
          <button
            onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
            disabled={page >= totalPages}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}
    </div>
  );
}
