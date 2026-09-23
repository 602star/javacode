"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";

type LogRow = {
  id: number;
  admin_id: number | null;
  username: string | null;
  action: string;
  target: string | null;
  detail: string | null;
  ip: string | null;
  level: "info" | "warn" | "danger";
  created_at: string;
};

const PAGE_SIZE = 30;

const ACTION_LABEL: Record<string, string> = {
  "admin.login": "登录成功",
  "admin.login_failed": "登录失败",
  "admin.logout": "退出登录",
  "admin.password_change": "修改自己密码",
  "admin.reset_password": "重置他人密码",
  "admin.role_change": "调整角色",
  "admin.enable": "启用管理员",
  "admin.disable": "停用管理员",
  "admin.create": "新增管理员",
  "admin.delete": "删除管理员",
  "logs.export": "导出日志",
  "project.create": "新增项目",
  "project.update": "修改项目",
  "project.delete": "删除项目",
  "tag.create": "新增标签",
  "tag.rename": "重命名标签",
  "tag.delete": "删除标签",
  "category.create": "新增分类",
  "category.update": "修改分类",
  "category.delete": "删除分类",
  "user.ban": "禁用用户",
  "user.unban": "启用用户",
  "user.delete": "删除用户",
  "grant.revoke": "撤销凭证",
  "grant.restore": "恢复凭证",
  "grant.reset_count": "重置下载次数",
  "grant.extend": "延长凭证有效期",
  "settings.update": "更新站点设置",
  "upload.delivery": "上传交付文件",
  "code.generate": "生成兑换码",
  "code.import": "导入兑换码",
  "code.use": "核销兑换码",
  "code.reset": "重置兑换码",
  "code.disable": "禁用兑换码",
  "code.enable": "启用兑换码",
  "code.delete": "删除兑换码",
};

/** 分类筛选：值与后端 CATEGORIES 前缀保持一致 */
const CATEGORIES = [
  { value: "", label: "全部" },
  { value: "login", label: "登录相关" },
  { value: "project", label: "项目" },
  { value: "user", label: "用户" },
  { value: "code", label: "兑换码" },
  { value: "grant", label: "交付凭证" },
  { value: "settings", label: "站点设置" },
  { value: "category", label: "分类" },
  { value: "tag", label: "标签" },
  { value: "admin", label: "管理员" },
];

const LEVELS = [
  { value: "", label: "全部级别" },
  { value: "info", label: "常规" },
  { value: "warn", label: "留意" },
  { value: "danger", label: "高风险" },
];

const LEVEL_STYLE: Record<string, string> = {
  info: "bg-line text-muted",
  warn: "bg-amber-100 text-amber-700",
  danger: "bg-red-100 text-red-600",
};

const LEVEL_LABEL: Record<string, string> = {
  info: "常规",
  warn: "留意",
  danger: "高风险",
};

const inputCls =
  "rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none";

export default function AdminLogsTable() {
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [actors, setActors] = useState<string[]>([]);
  const [page, setPage] = useState(1);

  // 输入态
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [level, setLevel] = useState("");
  const [username, setUsername] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // 已提交态（驱动请求）
  const [applied, setApplied] = useState({
    q: "",
    category: "",
    level: "",
    username: "",
    from: "",
    to: "",
  });

  const { loading } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(applied)) {
        if (v) params.set(k, v);
      }
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/logs?${params.toString()}`);
      return await res.json();
    },
    [applied, page],
    (data: { logs?: unknown[]; total?: number; actors?: string[] }) => {
      setLogs((data.logs as LogRow[]) || []);
      setTotal(data.total || 0);
      if (data.actors) setActors(data.actors);
    }
  );

  function search(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setApplied({ q, category, level, username, from, to });
  }

  function reset() {
    setQ("");
    setCategory("");
    setLevel("");
    setUsername("");
    setFrom("");
    setTo("");
    setPage(1);
    setApplied({ q: "", category: "", level: "", username: "", from: "", to: "" });
  }

  /** 导出沿用当前筛选条件 */
  function exportCsv() {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(applied)) {
      if (v) params.set(k, v);
    }
    // 这里是文件下载而非页面跳转，必须走真实导航才能触发
    // Content-Disposition: attachment，用 next/link 或 router.push 都拿不到文件。
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/api/admin/logs/export?${params.toString()}`;
  }

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const hasFilter = Object.values(applied).some(Boolean);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">操作日志</h1>
          <p className="mt-1 text-sm text-muted">
            共 {total} 条。记录登录、数据变更与敏感操作，仅超级管理员可见。
          </p>
        </div>
        <button
          onClick={exportCsv}
          disabled={total === 0}
          className="rounded-lg border border-line bg-surface px-4 py-2 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
        >
          ⬇️ 导出 CSV{hasFilter ? "（当前筛选）" : ""}
        </button>
      </div>

      {/* —— 筛选栏 —— */}
      <form onSubmit={search} className="mt-5 rounded-2xl border border-line bg-surface p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="关键词（操作人 / 操作 / 对象 / 详情 / IP）"
            aria-label="日志关键词"
            className={`${inputCls} w-full`}
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="日志分类"
            className={`${inputCls} w-full`}
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            aria-label="日志级别"
            className={`${inputCls} w-full`}
          >
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
          <select
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={`${inputCls} w-full`}
          >
            <option value="">全部操作人</option>
            {actors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className={`${inputCls} w-full`}
            />
            <span className="text-sm text-muted">至</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={`${inputCls} w-full`}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-primary py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
            >
              筛选
            </button>
            <button
              type="button"
              onClick={reset}
              className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary"
            >
              重置
            </button>
          </div>
        </div>
      </form>

      {/* —— 列表 —— */}
      <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-bg text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">时间</th>
                <th className="px-4 py-2.5 font-medium">级别</th>
                <th className="px-4 py-2.5 font-medium">操作人</th>
                <th className="px-4 py-2.5 font-medium">操作</th>
                <th className="px-4 py-2.5 font-medium">对象 / 详情</th>
                <th className="px-4 py-2.5 font-medium">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted">
                    加载中...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted">
                    没有匹配的记录
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id} className="hover:bg-bg">
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                      {l.created_at}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                          LEVEL_STYLE[l.level] ?? LEVEL_STYLE.info
                        }`}
                      >
                        {LEVEL_LABEL[l.level] ?? l.level}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-ink-soft">
                      {l.username ?? <span className="text-muted">未登录</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-ink">
                      {ACTION_LABEL[l.action] ?? l.action}
                    </td>
                    <td className="px-4 py-2.5 text-ink-soft">
                      {l.target && (
                        <span className="font-mono text-xs text-muted">{l.target}</span>
                      )}
                      {l.target && l.detail && <span className="mx-1">·</span>}
                      {l.detail}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">
                      {l.ip ?? "-"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* —— 分页 —— */}
      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-2">
          <button
            onClick={() => setPage((p) => Math.max(p - 1, 1))}
            disabled={page <= 1}
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            上一页
          </button>
          <span className="text-sm text-muted">
            {page} / {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
            disabled={page >= totalPages}
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}
    </div>
  );
}