"use client";

import { useEffect, useRef, useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";
import AdminPagination from "@/components/admin/AdminPagination";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import {
  readUrlInt,
  readUrlParam,
  useSyncUrlParams,
} from "@/lib/use-admin-url-sync";
import ProjectPicker, {
  type PickerCategory,
  type PickerProject,
} from "@/components/admin/ProjectPicker";

type CodeRow = {
  id: number;
  code: string;
  project_id: string;
  code_type?: string;
  bundle_project_ids?: string | null;
  status: string;
  note?: string | null;
  expires_at?: string | null;
  issued_order_no?: string | null;
  redeemed_at: string | null;
  redeemed_ip: string | null;
  created_at: string;
  project_title: string | null;
};

type Summary = {
  total: number;
  unused: number;
  used: number;
  disabled: number;
};

type BundleOption = {
  id: number;
  title: string;
  projectIds: string[];
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  unused: { label: "未使用", cls: "bg-success/10 text-success" },
  used: { label: "已使用", cls: "bg-line text-muted" },
  disabled: { label: "已禁用", cls: "bg-red-100 text-red-600" },
};

function isExpired(expiresAt?: string | null): boolean {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt.replace(" ", "T"));
  return Number.isFinite(ms) && ms <= Date.now();
}

export default function CodesManager({
  initialQuery = "",
  initialStatus = "",
}: {
  initialQuery?: string;
  initialStatus?: string;
}) {
  const { toast, confirmDialog } = useAdminFeedback();
  const [codes, setCodes] = useState<CodeRow[]>([]);
  const [summary, setSummary] = useState<Summary>({
    total: 0,
    unused: 0,
    used: 0,
    disabled: 0,
  });
  const [projects, setProjects] = useState<PickerProject[]>([]);
  const [categories, setCategories] = useState<PickerCategory[]>([]);
  const [bundles, setBundles] = useState<BundleOption[]>([]);
  const pendingBundleIdRef = useRef<string | null>(null);

  // 列表筛选
  const [statusFilter, setStatusFilter] = useState(() =>
    readUrlParam("status", initialStatus)
  );
  const [issuedFilter, setIssuedFilter] = useState(() => readUrlParam("issued"));
  const [codeTypeFilter, setCodeTypeFilter] = useState(() =>
    readUrlParam("codeType")
  );
  const [projectFilter, setProjectFilter] = useState(() =>
    readUrlParam("projectId")
  );
  const [from, setFrom] = useState(() => readUrlParam("from"));
  const [to, setTo] = useState(() => readUrlParam("to"));
  const [q, setQ] = useState(() => readUrlParam("q", initialQuery));
  const [query, setQuery] = useState(() => readUrlParam("q", initialQuery));
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [page, setPage] = useState(() => readUrlInt("page", 1));
  const [pageSize, setPageSize] = useState(() => readUrlInt("pageSize", 20));
  const [total, setTotal] = useState(0);

  // 复制反馈
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [bulkCopied, setBulkCopied] = useState(false);
  const [genCopied, setGenCopied] = useState(false);

  // 弹窗：批量生成 / 批量导入
  const [modalMode, setModalMode] = useState<"generate" | "import" | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");

  // 批量生成表单
  const [genCodeType, setGenCodeType] = useState<"single" | "bundle" | "any">("single");
  const [genProject, setGenProject] = useState("");
  const [genBundleIds, setGenBundleIds] = useState<string[]>([]);
  const [genCount, setGenCount] = useState(10);
  const [genPrefix, setGenPrefix] = useState("CN");
  const [genNote, setGenNote] = useState("");
  const [genExpires, setGenExpires] = useState("");
  const [generated, setGenerated] = useState<string[]>([]);

  // 批量导入表单
  const [impProject, setImpProject] = useState("");
  const [impText, setImpText] = useState("");
  const [impNote, setImpNote] = useState("");
  const [impExpires, setImpExpires] = useState("");

  // 必须在 useSyncUrlParams 之前读取一次性深链参数（bundleId / projectIds），
  // 否则 useSyncUrlParams 会先 replaceState 清空未声明的参数导致套餐预填失效。
  useEffect(() => {
    const bundleIdParam = readUrlParam("bundleId");
    const projectIdsParam = readUrlParam("projectIds");
    if (!bundleIdParam && !projectIdsParam) return;
    const ids = projectIdsParam
      ? projectIdsParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    if (bundleIdParam) pendingBundleIdRef.current = bundleIdParam;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setGenCodeType("bundle");
      if (ids.length > 0) setGenBundleIds(ids);
      setModalMode("generate");
      setMsg("");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useSyncUrlParams({
    status: statusFilter,
    issued: issuedFilter,
    codeType: codeTypeFilter,
    projectId: projectFilter,
    from,
    to,
    q: query,
    page,
    pageSize,
  });

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (issuedFilter) params.set("issued", issuedFilter);
      if (codeTypeFilter) params.set("codeType", codeTypeFilter);
      if (projectFilter) params.set("projectId", projectFilter);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (query) params.set("q", query);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      const res = await fetch(`/api/admin/redeem-codes?${params.toString()}`);
      return await res.json();
    },
    [statusFilter, issuedFilter, codeTypeFilter, projectFilter, from, to, query, page, pageSize],
    (data: { codes?: unknown[]; total?: number; summary?: Summary }) => {
      setCodes((data.codes as CodeRow[]) || []);
      setTotal(data.total || 0);
      if (data.summary) setSummary(data.summary);
      setSelectedIds([]);
    }
  );

  useFetchOnMount(
    async () => {
      const [pRes, cRes, bRes] = await Promise.all([
        fetch("/api/admin/projects"),
        fetch("/api/admin/categories"),
        fetch("/api/admin/bundles").catch(() => null),
      ]);
      const [pData, cData, bData] = await Promise.all([
        pRes.json(),
        cRes.json(),
        bRes && bRes.ok ? bRes.json().catch(() => ({})) : Promise.resolve({}),
      ]);
      return {
        projects: (pData.projects as PickerProject[]) || [],
        categories: (cData.categories as PickerCategory[]) || [],
        bundles: (bData.bundles as BundleOption[]) || [],
      };
    },
    [],
    (data: {
      projects: PickerProject[];
      categories: PickerCategory[];
      bundles: BundleOption[];
    }) => {
      setProjects(data.projects);
      setCategories(data.categories);
      setBundles(data.bundles);
      if (pendingBundleIdRef.current) {
        const matched = data.bundles.find(
          (b) => String(b.id) === pendingBundleIdRef.current
        );
        pendingBundleIdRef.current = null;
        if (matched) {
          setGenBundleIds((prev) => (prev.length > 0 ? prev : matched.projectIds));
          setGenNote((prev) => prev || matched.title);
        }
      }
    }
  );

  function openModal(mode: "generate" | "import") {
    setModalMode(mode);
    setMsg("");
    // 如果列表正在按某个项目筛选，顺手预填到弹窗里减少一次选择
    if (projectFilter) {
      if (mode === "generate" && !genProject) setGenProject(projectFilter);
      if (mode === "import" && !impProject) setImpProject(projectFilter);
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (genCodeType === "single" && !genProject) return;
    if (genCodeType === "bundle" && genBundleIds.length < 2) {
      setMsg("套餐合集码请至少勾选 2 个项目");
      return;
    }
    setSubmitting(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/redeem-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate",
          codeType: genCodeType,
          projectId: genCodeType === "any" ? "*" : genProject,
          bundleProjectIds: genCodeType === "bundle" ? genBundleIds : undefined,
          count: genCount,
          prefix: genPrefix,
          note: genNote.trim() || undefined,
          expiresAt: genExpires || undefined,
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
    } catch {
      setMsg("网络错误，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    if (!impProject) return;
    setMsg("");
    const list = impText
      .split(/[\n,，]/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (list.length === 0) {
      setMsg("请粘贴兑换码（每行一个）");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/redeem-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "import",
          projectId: impProject,
          codes: list,
          note: impNote.trim() || undefined,
          expiresAt: impExpires || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setImpText("");
        setMsg(`成功导入 ${data.count} 个（跳过重复 ${data.skipped} 个）`);
        setPage(1);
        load();
      } else {
        setMsg(data.error || "导入失败");
      }
    } catch {
      setMsg("网络错误，请重试");
    } finally {
      setSubmitting(false);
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
      toast(data.error || "操作失败，请重试", "error");
      return;
    }
    load();
  }

  async function remove(id: number) {
    const ok = await confirmDialog({
      title: "删除兑换码",
      message: "确定删除该兑换码？此操作不可恢复。",
      danger: true,
      confirmText: "删除",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/redeem-codes/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast(data.error || "删除失败，请重试", "error");
      return;
    }
    toast("已删除兑换码");
    load();
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (selectedIds.length === codes.length && codes.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(codes.map((c) => c.id));
    }
  }

  async function copyCode(id: number, code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      toast("复制失败，请手动复制", "error");
    }
  }

  async function copySelectedCodes() {
    const picked = codes
      .filter((c) => selectedIds.includes(c.id))
      .map((c) => c.code);
    if (picked.length === 0) return;
    try {
      await navigator.clipboard.writeText(picked.join("\n"));
      setBulkCopied(true);
      setTimeout(() => setBulkCopied(false), 1800);
    } catch {
      toast("复制失败，请检查剪贴板权限", "error");
    }
  }

  async function copyGeneratedCodes() {
    if (generated.length === 0) return;
    try {
      await navigator.clipboard.writeText(generated.join("\n"));
      setGenCopied(true);
      setTimeout(() => setGenCopied(false), 1800);
    } catch {
      toast("复制失败，请检查剪贴板权限", "error");
    }
  }

  function downloadGeneratedTxt() {
    if (generated.length === 0) return;
    const blob = new Blob([generated.join("\n") + "\n"], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `redeem-codes-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function bulkAction(act: "disable" | "enable" | "delete") {
    if (selectedIds.length === 0) return;
    const label =
      act === "disable" ? "禁用" : act === "enable" ? "启用" : "删除";
    const ok = await confirmDialog({
      title: `批量${label}兑换码`,
      message: `确定批量${label}选中的 ${selectedIds.length} 条兑换码？`,
      danger: act === "delete",
      confirmText: label,
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/admin/redeem-codes", {
        method: act === "delete" ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          act === "delete" ? { ids: selectedIds } : { ids: selectedIds, action: act }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error || `批量${label}失败`, "error");
        return;
      }
      toast(`已批量${label} ${data.affected ?? selectedIds.length} 条兑换码`);
      setSelectedIds([]);
      load();
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleExport() {
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (issuedFilter) params.set("issued", issuedFilter);
    if (codeTypeFilter) params.set("codeType", codeTypeFilter);
    if (projectFilter) params.set("projectId", projectFilter);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (query) params.set("q", query);
    const res = await fetch(
      `/api/admin/redeem-codes/export?${params.toString()}`
    );
    if (!res.ok) {
      toast("导出失败", "error");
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

  const selectedGenProject = projects.find((p) => p.id === genProject);
  const selectedImpProject = projects.find((p) => p.id === impProject);
  const hasFilters = Boolean(
    statusFilter || issuedFilter || codeTypeFilter || projectFilter || from || to || query
  );

  const statCards = [
    { key: "", label: "全部兑换码", value: summary.total, tone: "text-ink" },
    {
      key: "unused",
      label: "未使用库存",
      value: summary.unused,
      tone: "text-success",
    },
    { key: "used", label: "已使用", value: summary.used, tone: "text-ink-soft" },
    {
      key: "disabled",
      label: "已禁用",
      value: summary.disabled,
      tone: "text-red-500",
    },
  ];

  return (
    <div>
      {/* 顶部标题与高频操作按钮 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            兑换码管理
          </h1>
          <p className="mt-1 text-sm text-muted">
            查看库存、一键复制发码、批量生成与导入
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openModal("generate")}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            ➕ 批量生成
          </button>
          <button
            type="button"
            onClick={() => openModal("import")}
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-primary hover:text-primary"
          >
            📥 批量导入
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            ⬇ 导出 CSV
          </button>
        </div>
      </div>

      {/* 状态库存统计条（点击直接切换筛选） */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {statCards.map((card) => {
          const active = statusFilter === card.key;
          return (
            <button
              key={card.key || "all"}
              type="button"
              onClick={() => {
                setStatusFilter(card.key);
                setPage(1);
              }}
              className={`rounded-xl border px-4 py-3 text-left transition-all ${
                active
                  ? "border-primary bg-primary-soft/50 shadow-xs"
                  : "border-line bg-surface hover:border-primary/40"
              }`}
            >
              <div className="text-xs text-muted">{card.label}</div>
              <div
                className={`mt-1 font-display text-2xl font-semibold ${card.tone}`}
              >
                {card.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* 操作提示 / 最近生成结果条 */}
      {msg && !modalMode && (
        <div className="mt-4 flex items-center justify-between rounded-xl border border-success/30 bg-success/10 px-4 py-2.5 text-sm text-success">
          <span>{msg}</span>
          <button
            type="button"
            onClick={() => setMsg("")}
            className="text-xs opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {generated.length > 0 && !modalMode && (
        <div className="mt-4 rounded-xl border border-primary/30 bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-ink">
              本次新生成 {generated.length} 个兑换码
            </span>
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={copyGeneratedCodes}
                className="rounded-md bg-primary px-3 py-1 font-medium text-white hover:bg-primary-hover"
              >
                {genCopied ? "✓ 已复制全部" : "📋 一键复制全部"}
              </button>
              <button
                type="button"
                onClick={downloadGeneratedTxt}
                className="rounded-md border border-line bg-bg px-3 py-1 font-medium text-ink-soft hover:border-primary hover:text-primary"
              >
                ⬇ 下载 TXT
              </button>
              <button
                type="button"
                onClick={() => setGenerated([])}
                className="rounded-md px-2 py-1 text-muted hover:text-ink"
              >
                收起
              </button>
            </div>
          </div>
          <pre className="mt-2.5 max-h-36 overflow-auto rounded-lg bg-bg p-3 font-mono text-xs leading-relaxed text-ink">
            {generated.join("\n")}
          </pre>
        </div>
      )}

      {/* 筛选工具栏：按分组/标签选项目 + 关键词搜索 */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ProjectPicker
            projects={projects}
            categories={categories}
            value={projectFilter}
            onChange={(id) => {
              setProjectFilter(id);
              setPage(1);
            }}
            allowAll
            allLabel="全部项目（按分类/标签筛选）"
            ariaLabel="按项目筛选兑换码"
            className="w-64 sm:w-72"
          />

          <select
            value={issuedFilter}
            onChange={(e) => {
              setIssuedFilter(e.target.value);
              setPage(1);
            }}
            aria-label="按发卡状态筛选"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
          >
            <option value="">全部发卡状态</option>
            <option value="unissued">仅未发卡库存</option>
            <option value="issued">已通过 API 发出</option>
          </select>

          <select
            value={codeTypeFilter}
            onChange={(e) => {
              setCodeTypeFilter(e.target.value);
              setPage(1);
            }}
            aria-label="按兑换码类型筛选"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
          >
            <option value="">全部类型</option>
            <option value="single">单项目码</option>
            <option value="bundle">套餐合集码</option>
            <option value="any">全站通兑码</option>
          </select>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setQuery(q.trim());
            }}
            className="flex items-center gap-1.5"
          >
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索兑换码 / 订单号 / 备注..."
              aria-label="搜索兑换码"
              className="w-48 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none sm:w-56"
            />
            <button
              type="submit"
              className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
            >
              搜索
            </button>
          </form>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter("");
                setIssuedFilter("");
                setCodeTypeFilter("");
                setProjectFilter("");
                setFrom("");
                setTo("");
                setQ("");
                setQuery("");
                setPage(1);
              }}
              className="text-xs font-medium text-primary hover:underline"
            >
              清空筛选
            </button>
          )}
        </div>

        <span className="text-xs text-muted">当前匹配 {total} 条</span>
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

      {/* 批量操作条 */}
      {selectedIds.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft/50 px-3.5 py-2 text-xs">
          <span className="font-medium text-ink">
            已选 {selectedIds.length} 条
          </span>
          <button
            type="button"
            onClick={copySelectedCodes}
            className="rounded-md bg-primary px-2.5 py-1 font-medium text-white hover:bg-primary-hover"
          >
            {bulkCopied ? "✓ 已复制" : "📋 复制选中码"}
          </button>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={() => bulkAction("disable")}
            className="rounded-md border border-line bg-surface px-2.5 py-1 font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            批量禁用
          </button>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={() => bulkAction("enable")}
            className="rounded-md border border-line bg-surface px-2.5 py-1 font-medium text-success hover:border-success disabled:opacity-50"
          >
            批量启用
          </button>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={async () => {
              const note = prompt("输入新的批次/渠道备注（留空表示清除备注）：", "");
              if (note === null) return;
              setBulkBusy(true);
              try {
                const res = await fetch("/api/admin/redeem-codes", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ ids: selectedIds, action: "set_note", note }),
                });
                if (res.ok) {
                  toast("已批量更新备注");
                  load();
                } else {
                  toast((await res.json().catch(() => ({}))).error || "修改失败", "error");
                }
              } finally {
                setBulkBusy(false);
              }
            }}
            className="rounded-md border border-line bg-surface px-2.5 py-1 font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            改备注
          </button>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={async () => {
              const exp = prompt("输入新的截止日期 YYYY-MM-DD（留空表示永不过期）：", "");
              if (exp === null) return;
              setBulkBusy(true);
              try {
                const res = await fetch("/api/admin/redeem-codes", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ ids: selectedIds, action: "set_expires", expiresAt: exp }),
                });
                if (res.ok) {
                  toast("已批量更新有效期");
                  load();
                } else {
                  toast((await res.json().catch(() => ({}))).error || "设置失败", "error");
                }
              } finally {
                setBulkBusy(false);
              }
            }}
            className="rounded-md border border-line bg-surface px-2.5 py-1 font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            改有效期
          </button>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={() => bulkAction("delete")}
            className="rounded-md border border-red-200 bg-surface px-2.5 py-1 font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            批量删除
          </button>
        </div>
      )}

      {/* 兑换码列表 */}
      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[780px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  aria-label="全选当前页"
                  checked={codes.length > 0 && selectedIds.length === codes.length}
                  onChange={toggleSelectAll}
                />
              </th>
              <th className="px-4 py-3 font-medium">兑换码</th>
              <th className="px-4 py-3 font-medium">关联项目</th>
              <th className="px-4 py-3 font-medium">备注 / 有效期</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">兑换时间</th>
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
            ) : codes.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  暂无匹配的兑换码
                </td>
              </tr>
            ) : (
              codes.map((c) => {
                const expired =
                  c.status === "unused" && isExpired(c.expires_at);
                return (
                  <tr
                    key={c.id}
                    className="border-b border-line last:border-0 hover:bg-bg/40"
                  >
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`选择 ${c.code}`}
                        checked={selectedIds.includes(c.id)}
                        onChange={() => toggleSelect(c.id)}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-medium text-ink">
                          {c.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyCode(c.id, c.code)}
                          title="复制兑换码"
                          className={`rounded border px-1.5 py-0.5 text-[11px] transition-colors ${
                            copiedId === c.id
                              ? "border-success/40 bg-success/10 text-success"
                              : "border-line bg-bg text-muted hover:border-primary hover:text-primary"
                          }`}
                        >
                          {copiedId === c.id ? "✓ 已复制" : "复制"}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">
                      {c.code_type === "any" && c.project_id === "*" ? (
                        <span className="rounded bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                          🌟 全站通兑（任选 1 项）
                        </span>
                      ) : c.code_type === "bundle" ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                            📦 套餐
                          </span>
                          <span>
                            {c.project_title || c.project_id} 等{" "}
                            {(() => {
                              try {
                                const arr = JSON.parse(c.bundle_project_ids || "[]");
                                return Array.isArray(arr) ? arr.length : 1;
                              } catch {
                                return 1;
                              }
                            })()}{" "}
                            项
                          </span>
                        </span>
                      ) : (
                        <span>
                          {c.code_type === "any" && (
                            <span className="mr-1 rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary">
                              通兑已选
                            </span>
                          )}
                          {c.project_title || c.project_id}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-soft">
                      <div>{c.note || <span className="text-muted">—</span>}</div>
                      {c.expires_at && (
                        <div
                          className={`mt-0.5 text-[11px] ${
                            expired ? "font-medium text-red-500" : "text-amber-700"
                          }`}
                        >
                          止 {c.expires_at.slice(0, 10)}
                          {expired ? "（已过期）" : ""}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_META[c.status]?.cls}`}
                        >
                          {STATUS_META[c.status]?.label || c.status}
                        </span>
                        {expired && (
                          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                            已过期
                          </span>
                        )}
                        {c.issued_order_no && (
                          <span
                            className="rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-700"
                            title={`已通过发卡 API 发出，订单号：${c.issued_order_no}`}
                          >
                            已发卡:{c.issued_order_no.slice(0, 14)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-soft">
                      {c.redeemed_at || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2 text-xs">
                        {c.status === "unused" && (
                          <button
                            onClick={() => action(c.id, "use")}
                            className="text-success hover:underline"
                          >
                            核销
                          </button>
                        )}
                        {c.status === "used" && (
                          <button
                            onClick={() => action(c.id, "reset")}
                            className="text-primary hover:underline"
                          >
                            重置
                          </button>
                        )}
                        {c.status === "unused" && (
                          <button
                            onClick={() => action(c.id, "disable")}
                            className="text-muted hover:underline"
                          >
                            禁用
                          </button>
                        )}
                        {c.status === "disabled" && (
                          <button
                            onClick={() => action(c.id, "enable")}
                            className="text-success hover:underline"
                          >
                            启用
                          </button>
                        )}
                        <button
                          onClick={() => remove(c.id)}
                          className="text-red-500 hover:underline"
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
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

      {/* 批量生成 / 批量导入弹窗 */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onKeyDown={(e) => {
            if (e.key === "Escape") setModalMode(null);
          }}
        >
          <div className="w-full max-w-xl rounded-2xl bg-surface p-6 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-line bg-bg p-0.5 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setModalMode("generate");
                    setMsg("");
                  }}
                  className={`rounded-md px-3.5 py-1.5 font-medium transition-colors ${
                    modalMode === "generate"
                      ? "bg-primary text-white"
                      : "text-ink-soft hover:text-ink"
                  }`}
                >
                  🎟️ 批量生成
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalMode("import");
                    setMsg("");
                  }}
                  className={`rounded-md px-3.5 py-1.5 font-medium transition-colors ${
                    modalMode === "import"
                      ? "bg-primary text-white"
                      : "text-ink-soft hover:text-ink"
                  }`}
                >
                  📥 批量导入
                </button>
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="关闭弹窗"
                className="rounded-lg p-1.5 text-muted hover:bg-bg hover:text-ink"
              >
                ✕
              </button>
            </div>

            {modalMode === "generate" ? (
              <form onSubmit={handleGenerate} className="mt-4 space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-soft">
                    兑换码类型
                  </label>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {(
                      [
                        { id: "single", label: "单项目码" },
                        { id: "bundle", label: "📦 套餐合集码" },
                        { id: "any", label: "🌟 全站通兑码" },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setGenCodeType(t.id)}
                        className={`rounded-lg border px-2.5 py-2 font-medium transition-colors ${
                          genCodeType === t.id
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-line bg-bg text-ink-soft hover:border-primary/50"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {genCodeType === "single" && (
                  <div>
                    <label className="mb-1 block text-sm font-medium text-ink">
                      关联项目 *
                    </label>
                    <ProjectPicker
                      projects={projects}
                      categories={categories}
                      value={genProject}
                      onChange={setGenProject}
                      placeholder="搜索或按分类/标签选择项目"
                      ariaLabel="选择生成兑换码的关联项目"
                    />
                    {selectedGenProject &&
                      selectedGenProject.status &&
                      selectedGenProject.status !== "published" && (
                        <p className="mt-1.5 text-xs text-amber-700">
                          ⚠️ 该项目当前为「已下架/草稿」状态，生成的兑换码在项目重新上架前暂不可核销。
                        </p>
                      )}
                  </div>
                )}

                {genCodeType === "bundle" && (
                  <div className="space-y-2">
                    {bundles.length > 0 && (
                      <div>
                        <label
                          htmlFor="gen-bundle-preset"
                          className="mb-1 block text-xs font-medium text-ink-soft"
                        >
                          从已有套餐快速填充（选填）
                        </label>
                        <select
                          id="gen-bundle-preset"
                          defaultValue=""
                          onChange={(e) => {
                            const picked = bundles.find(
                              (b) => String(b.id) === e.target.value
                            );
                            if (picked) {
                              setGenBundleIds([...picked.projectIds]);
                              if (!genNote.trim()) setGenNote(picked.title);
                              toast(`已填充套餐「${picked.title}」的 ${picked.projectIds.length} 个项目`);
                            }
                          }}
                          className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink focus:border-primary focus:outline-none"
                        >
                          <option value="">选择已有套餐自动勾选项目...</option>
                          {bundles.map((b) => (
                            <option key={b.id} value={String(b.id)}>
                              {b.title}（{b.projectIds.length} 个项目）
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block text-sm font-medium text-ink">
                        选择套餐包含的项目（已选 {genBundleIds.length} 个，至少 2 个）*
                      </label>
                      <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-line bg-bg p-2 text-xs">
                      {projects.map((p) => {
                        const checked = genBundleIds.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 hover:bg-surface"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setGenBundleIds((prev) =>
                                    e.target.checked
                                      ? [...prev, p.id]
                                      : prev.filter((id) => id !== p.id)
                                  )
                                }
                              />
                              <span className="truncate text-ink">{p.title}</span>
                            </span>
                            {p.status && p.status !== "published" && (
                              <span className="shrink-0 text-[10px] text-muted">草稿</span>
                            )}
                          </label>
                        );
                      })}
                      </div>
                    </div>
                  </div>
                )}

                {genCodeType === "any" && (
                  <p className="rounded-lg bg-primary-soft/40 px-3 py-2 text-xs text-ink-soft">
                    🌟 全站通兑码核销时，买家可在前台任选 1 个已发布且已配置交付的项目进行解锁。
                  </p>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="gen-count"
                      className="mb-1 block text-xs font-medium text-ink-soft"
                    >
                      生成数量（1~500）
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
                    <label
                      htmlFor="gen-prefix"
                      className="mb-1 block text-xs font-medium text-ink-soft"
                    >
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

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="gen-note"
                      className="mb-1 block text-xs font-medium text-ink-soft"
                    >
                      批次 / 渠道备注（选填）
                    </label>
                    <input
                      id="gen-note"
                      value={genNote}
                      onChange={(e) => setGenNote(e.target.value)}
                      placeholder="如：闲鱼店 / 活动批A"
                      className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="gen-expires"
                      className="mb-1 block text-xs font-medium text-ink-soft"
                    >
                      截止日期（选填）
                    </label>
                    <input
                      id="gen-expires"
                      type="date"
                      value={genExpires}
                      onChange={(e) => setGenExpires(e.target.value)}
                      className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                {msg && (
                  <div className="rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink">
                    {msg}
                  </div>
                )}

                {generated.length > 0 && (
                  <div className="rounded-lg border border-primary/30 bg-bg p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-ink">
                        已生成 {generated.length} 条
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={copyGeneratedCodes}
                          className="font-medium text-primary hover:underline"
                        >
                          {genCopied ? "✓ 已复制" : "一键复制"}
                        </button>
                        <button
                          type="button"
                          onClick={downloadGeneratedTxt}
                          className="text-ink-soft hover:text-primary hover:underline"
                        >
                          下载 TXT
                        </button>
                      </div>
                    </div>
                    <pre className="mt-2 max-h-32 overflow-auto rounded bg-surface p-2 font-mono text-[11px] text-ink">
                      {generated.join("\n")}
                    </pre>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalMode(null)}
                    className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft hover:bg-bg"
                  >
                    关闭
                  </button>
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      (genCodeType === "single" && !genProject) ||
                      (genCodeType === "bundle" && genBundleIds.length < 2)
                    }
                    className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
                  >
                    {submitting ? "生成中..." : "生成兑换码"}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleImport} className="mt-4 space-y-3.5">
                <div>
                  <label className="mb-1 block text-sm font-medium text-ink">
                    关联项目 *
                  </label>
                  <ProjectPicker
                    projects={projects}
                    categories={categories}
                    value={impProject}
                    onChange={setImpProject}
                    placeholder="搜索或按分类/标签选择项目"
                    ariaLabel="选择导入兑换码的关联项目"
                  />
                  {selectedImpProject &&
                    selectedImpProject.status &&
                    selectedImpProject.status !== "published" && (
                      <p className="mt-1.5 text-xs text-amber-700">
                        ⚠️ 该项目当前为「已下架/草稿」状态，导入的兑换码在项目重新上架前暂不可核销。
                      </p>
                    )}
                </div>

                <div>
                  <label
                    htmlFor="imp-text"
                    className="mb-1 block text-xs font-medium text-ink-soft"
                  >
                    兑换码（每行一个，或逗号分隔）
                  </label>
                  <textarea
                    id="imp-text"
                    rows={5}
                    value={impText}
                    onChange={(e) => setImpText(e.target.value)}
                    placeholder={"CN-XXXX-XXXX-XXXX\nCN-YYYY-YYYY-YYYY"}
                    className="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="imp-note"
                      className="mb-1 block text-xs font-medium text-ink-soft"
                    >
                      批次 / 渠道备注（选填）
                    </label>
                    <input
                      id="imp-note"
                      value={impNote}
                      onChange={(e) => setImpNote(e.target.value)}
                      placeholder="如：淘宝店铺"
                      className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="imp-expires"
                      className="mb-1 block text-xs font-medium text-ink-soft"
                    >
                      截止日期（选填）
                    </label>
                    <input
                      id="imp-expires"
                      type="date"
                      value={impExpires}
                      onChange={(e) => setImpExpires(e.target.value)}
                      className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                {msg && (
                  <div className="rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink">
                    {msg}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalMode(null)}
                    className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft hover:bg-bg"
                  >
                    关闭
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !impProject || !impText.trim()}
                    className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
                  >
                    {submitting ? "导入中..." : "导入兑换码"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
