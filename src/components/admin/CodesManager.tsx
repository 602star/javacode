"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";

type CodeRow = {
  id: number;
  code: string;
  project_id: string;
  status: string;
  redeemed_at: string | null;
  redeemed_ip: string | null;
  created_at: string;
  project_title: string | null;
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  unused: { label: "未使用", cls: "bg-success/10 text-success" },
  used: { label: "已使用", cls: "bg-line text-muted" },
  disabled: { label: "已禁用", cls: "bg-red-100 text-red-600" },
};

const PAGE_SIZE = 20;

export default function CodesManager() {
  const [codes, setCodes] = useState<CodeRow[]>([]);
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  const [genProject, setGenProject] = useState("");
  const [genCount, setGenCount] = useState(10);
  const [genPrefix, setGenPrefix] = useState("CN");
  const [generated, setGenerated] = useState<string[]>([]);
  const [msg, setMsg] = useState("");

  const [impProject, setImpProject] = useState("");
  const [impText, setImpText] = useState("");

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/redeem-codes?${params.toString()}`);
      return await res.json();
    },
    [statusFilter, page],
    (data: { codes?: unknown[]; total?: number }) => {
      setCodes((data.codes as CodeRow[]) || []);
      setTotal(data.total || 0);
    }
  );

  useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/projects");
      return await res.json();
    },
    [],
    (data: { projects?: unknown[] }) =>
      setProjects((data.projects as { id: string; title: string }[]) || [])
  );

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/admin/redeem-codes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "generate",
        projectId: genProject,
        count: genCount,
        prefix: genPrefix,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setGenerated(data.codes || []);
      setMsg(`成功生成 ${data.count} 个兑换码`);
      setPage(1);
      load();
    } else {
      setMsg(data.error || "生成失败");
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const codes = impText
      .split(/[\n,，]/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (codes.length === 0) {
      setMsg("请粘贴兑换码（每行一个）");
      return;
    }
    const res = await fetch("/api/admin/redeem-codes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "import", projectId: impProject, codes }),
    });
    const data = await res.json();
    if (res.ok) {
      setMsg(
        `成功导入 ${data.count} 个兑换码${
          data.skipped ? `，跳过重复 ${data.skipped} 个` : ""
        }`
      );
      setImpText("");
      setPage(1);
      load();
    } else {
      setMsg(data.error || "导入失败");
    }
  }

  async function action(id: number, act: string) {
    const res = await fetch(`/api/admin/redeem-codes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: act }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setMsg(data.error || "操作失败，请重试");
      return;
    }
    load();
  }

  async function remove(id: number) {
    if (!confirm("确定删除该兑换码？")) return;
    const res = await fetch(`/api/admin/redeem-codes/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setMsg(data.error || "删除失败，请重试");
      return;
    }
    load();
  }

  function copyAll() {
    navigator.clipboard.writeText(generated.join("\n"));
  }

  async function handleExport() {
    const q = statusFilter ? `?status=${statusFilter}` : "";
    const res = await fetch(`/api/admin/redeem-codes/export${q}`);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setMsg(data.error || "导出失败");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "兑换码.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold text-ink">兑换码管理</h1>
      <p className="mt-1 text-sm text-muted">生成、导入、核销兑换码</p>

      {/* 生成 / 导入 */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-medium text-ink">🎟️ 批量生成</h2>
          <form onSubmit={handleGenerate} className="mt-4 space-y-3">
            <div>
              <label htmlFor="gen-project" className="mb-1 block text-sm text-ink-soft">
                关联项目
              </label>
              <select
                id="gen-project"
                value={genProject}
                onChange={(e) => setGenProject(e.target.value)}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
              >
                <option value="">请选择项目</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="gen-count" className="mb-1 block text-sm text-ink-soft">
                  数量
                </label>
                <input
                  id="gen-count"
                  type="number"
                  min={1}
                  max={500}
                  value={genCount}
                  onChange={(e) => setGenCount(Number(e.target.value))}
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="gen-prefix" className="mb-1 block text-sm text-ink-soft">
                  前缀
                </label>
                <input
                  id="gen-prefix"
                  value={genPrefix}
                  onChange={(e) => setGenPrefix(e.target.value)}
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={!genProject}
              className="w-full rounded-lg bg-primary py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              生成兑换码
            </button>
          </form>

          {generated.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted">本次生成 {generated.length} 个：</span>
                <button onClick={copyAll} className="text-xs text-primary hover:underline">
                  复制全部
                </button>
              </div>
              <div className="mt-2 max-h-32 overflow-auto rounded-lg bg-bg p-3 font-mono text-xs text-ink-soft">
                {generated.map((c) => (
                  <div key={c}>{c}</div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-medium text-ink">📥 批量导入</h2>
          <form onSubmit={handleImport} className="mt-4 space-y-3">
            <div>
              <label htmlFor="imp-project" className="mb-1 block text-sm text-ink-soft">
                关联项目
              </label>
              <select
                id="imp-project"
                value={impProject}
                onChange={(e) => setImpProject(e.target.value)}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
              >
                <option value="">请选择项目</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="imp-codes" className="mb-1 block text-sm text-ink-soft">
                兑换码（每行一个）
              </label>
              <textarea
                id="imp-codes"
                value={impText}
                onChange={(e) => setImpText(e.target.value)}
                rows={5}
                placeholder={"CN-XXXX-XXXX-XXXX\nCN-YYYY-YYYY-YYYY"}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs focus:border-primary focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!impProject}
              className="w-full rounded-lg bg-primary py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              导入兑换码
            </button>
          </form>
        </div>
      </div>

      {msg && (
        <div className="mt-4 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm text-ink-soft">
          {msg}
        </div>
      )}

      {/* 列表 */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted">状态筛选：</span>
          {["", "unused", "used", "disabled"].map((s) => (
            <button
              key={s || "all"}
              onClick={() => {
                setStatusFilter(s);
                setPage(1);
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                statusFilter === s
                  ? "bg-primary text-white"
                  : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
              }`}
            >
              {s === "" ? "全部" : STATUS_META[s].label}
            </button>
          ))}
          <span className="ml-2 text-xs text-muted">共 {total} 个</span>
        </div>
        <button
          onClick={handleExport}
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
        >
          ⬇ 导出 CSV
        </button>
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">兑换码</th>
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">兑换时间</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : codes.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted">
                  暂无兑换码
                </td>
              </tr>
            ) : (
              codes.map((c) => (
                <tr key={c.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-mono text-xs text-ink">{c.code}</td>
                  <td className="px-4 py-3 text-ink-soft">{c.project_title || c.project_id}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_META[c.status]?.cls}`}>
                      {STATUS_META[c.status]?.label || c.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{c.redeemed_at || "—"}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2 text-xs">
                      {c.status === "unused" && (
                        <button onClick={() => action(c.id, "use")} className="text-success hover:underline">
                          核销
                        </button>
                      )}
                      {c.status === "used" && (
                        <button onClick={() => action(c.id, "reset")} className="text-primary hover:underline">
                          重置
                        </button>
                      )}
                      {c.status !== "disabled" ? (
                        <button onClick={() => action(c.id, "disable")} className="text-muted hover:underline">
                          禁用
                        </button>
                      ) : (
                        <button onClick={() => action(c.id, "enable")} className="text-success hover:underline">
                          启用
                        </button>
                      )}
                      <button onClick={() => remove(c.id)} className="text-red-500 hover:underline">
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 分页 */}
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
