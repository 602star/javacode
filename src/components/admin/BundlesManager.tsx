"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type BundleProject = {
  id: string;
  title: string;
  price: string | null;
  status: string;
  deleted_at?: string | null;
};

type BundleRow = {
  id: number;
  title: string;
  subtitle: string | null;
  badge: string | null;
  projectIds: string[];
  projects: BundleProject[];
  price: string;
  originalPrice: string | null;
  computedOriginalPrice: string | null;
  savingsAmount: number;
  purchaseUrl: string | null;
  sortOrder: number;
  enabled: boolean;
  codeStock: number;
  updatedAt: string;
};

type ProjectOption = {
  id: string;
  title: string;
  price: string | null;
  status: string;
  category: string;
};

const EMPTY_FORM = {
  title: "",
  subtitle: "",
  badge: "",
  projectIds: [] as string[],
  price: "",
  originalPrice: "",
  purchaseUrl: "",
  sortOrder: 0,
  enabled: true,
};

function parseNum(v?: string | null): number {
  if (!v) return 0;
  const n = Number(String(v).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export default function BundlesManager() {
  const { toast, confirmDialog } = useAdminFeedback();
  const [bundles, setBundles] = useState<BundleRow[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [projFilter, setProjFilter] = useState("");
  const [saving, setSaving] = useState(false);

  const { loading, refresh } = useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/bundles");
      if (!res.ok) return null;
      return (await res.json()) as {
        bundles?: BundleRow[];
        projects?: ProjectOption[];
      };
    },
    [],
    (data) => {
      if (!data) return;
      setBundles(data.bundles ?? []);
      setProjects(data.projects ?? []);
    }
  );

  const filteredProjects = useMemo(() => {
    const q = projFilter.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
    );
  }, [projects, projFilter]);

  const activeProjectIdSet = useMemo(
    () => new Set(projects.map((p) => p.id)),
    [projects]
  );

  const staleProjectIds = useMemo(
    () => form.projectIds.filter((pid) => !activeProjectIdSet.has(pid)),
    [form.projectIds, activeProjectIdSet]
  );

  const selectedSum = useMemo(() => {
    const map = new Map(projects.map((p) => [p.id, p]));
    return form.projectIds.reduce(
      (acc, id) => acc + parseNum(map.get(id)?.price),
      0
    );
  }, [form.projectIds, projects]);

  const previewSavings = useMemo(() => {
    const orig = parseNum(form.originalPrice) || selectedSum;
    const cur = parseNum(form.price);
    return orig > cur && cur > 0 ? Math.round((orig - cur) * 100) / 100 : 0;
  }, [form.originalPrice, form.price, selectedSum]);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setProjFilter("");
    setFormOpen(true);
  }

  function openEdit(b: BundleRow) {
    setEditingId(b.id);
    setForm({
      title: b.title,
      subtitle: b.subtitle ?? "",
      badge: b.badge ?? "",
      projectIds: [...b.projectIds],
      price: b.price,
      originalPrice: b.originalPrice ?? "",
      purchaseUrl: b.purchaseUrl ?? "",
      sortOrder: b.sortOrder,
      enabled: b.enabled,
    });
    setProjFilter("");
    setFormOpen(true);
  }

  function toggleProject(id: string) {
    setForm((prev) => {
      const exists = prev.projectIds.includes(id);
      return {
        ...prev,
        projectIds: exists
          ? prev.projectIds.filter((x) => x !== id)
          : [...prev.projectIds, id],
      };
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (form.projectIds.length < 2) {
      toast("套餐合集至少需要选择 2 个项目", "error");
      return;
    }
    setSaving(true);
    try {
      const url = editingId
        ? `/api/admin/bundles/${editingId}`
        : "/api/admin/bundles";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error || "保存失败", "error");
        return;
      }
      toast(editingId ? "套餐已更新" : "套餐已创建", "success");
      setFormOpen(false);
      refresh();
    } finally {
      setSaving(false);
    }
  }

  async function toggleEnabled(b: BundleRow) {
    const res = await fetch(`/api/admin/bundles/${b.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !b.enabled }),
    });
    if (res.ok) {
      toast(b.enabled ? "已隐藏该套餐" : "已上架该套餐", "success");
      refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      toast(data.error || "操作失败", "error");
    }
  }

  async function remove(b: BundleRow) {
    const ok = await confirmDialog({
      title: `删除套餐「${b.title}」？`,
      message:
        "删除仅移除前台套餐展示卡片，不会删除已生成的套餐兑换码或项目本身。",
      confirmText: "确认删除",
      danger: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/bundles/${b.id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      toast("已删除套餐", "success");
      refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      toast(data.error || "删除失败", "error");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            🎁 套餐合集管理
          </h1>
          <p className="mt-1 text-sm text-muted">
            将多个项目打包成优惠合集展示在前台首页，配合「兑换码管理 → 套餐合集码」实现一键多项目交付。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/redeem-codes"
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            🎟️ 去生成套餐兑换码
          </Link>
          <button
            type="button"
            onClick={openCreate}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            + 新建套餐合集
          </button>
        </div>
      </div>

      {formOpen && (
        <form
          onSubmit={save}
          className="space-y-4 rounded-2xl border border-primary/30 bg-surface p-5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-ink">
              {editingId ? `编辑套餐 #${editingId}` : "新建套餐合集"}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-sm text-muted hover:text-ink"
            >
              ✕ 关闭
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">
                套餐名称 *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="例如：SpringBoot + 小程序毕设精选包"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">
                角标文字（选填）
              </label>
              <input
                type="text"
                maxLength={24}
                value={form.badge}
                onChange={(e) => setForm({ ...form, badge: e.target.value })}
                placeholder="留空且有差价时自动显示「立省 ¥XX」"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-ink">
                套餐卖点简介（选填）
              </label>
              <input
                type="text"
                maxLength={200}
                value={form.subtitle}
                onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                placeholder="例如：一次兑换同时解锁 3 套全栈项目源码、SQL 脚本与部署文档"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">
                套餐优惠价 *
              </label>
              <input
                type="text"
                required
                maxLength={32}
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="例如：¥249"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">
                划线原价（选填，留空自动汇总单品标价）
              </label>
              <input
                type="text"
                maxLength={32}
                value={form.originalPrice}
                onChange={(e) =>
                  setForm({ ...form, originalPrice: e.target.value })
                }
                placeholder={
                  selectedSum > 0
                    ? `自动计算：¥${Math.round(selectedSum * 100) / 100}`
                    : "例如：¥397"
                }
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
              />
              {previewSavings > 0 && (
                <p className="mt-1 text-xs text-success">
                  预览立省 ¥{previewSavings}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">
                专属发卡 / 购买链接（选填）
              </label>
              <input
                type="url"
                value={form.purchaseUrl}
                onChange={(e) =>
                  setForm({ ...form, purchaseUrl: e.target.value })
                }
                placeholder="留空则回退站点默认购买链接或客服扫码"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
              />
            </div>
            <div className="flex items-end gap-4">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium text-ink">
                  排序权重（越大越靠前）
                </label>
                <input
                  type="number"
                  value={form.sortOrder}
                  onChange={(e) =>
                    setForm({ ...form, sortOrder: Number(e.target.value) || 0 })
                  }
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                />
              </div>
              <label className="mb-2 flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) =>
                    setForm({ ...form, enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-primary"
                />
                前台展示
              </label>
            </div>
          </div>

          {/* 包含项目选择器 */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-ink">
                包含项目（至少选 2 个，已选 {form.projectIds.length} 个
                {selectedSum > 0 ? `，单买合计 ¥${Math.round(selectedSum * 100) / 100}` : ""}
                ）
              </label>
              <input
                type="text"
                value={projFilter}
                onChange={(e) => setProjFilter(e.target.value)}
                placeholder="筛选项目名称或 ID..."
                className="w-56 rounded-lg border border-line bg-bg px-2.5 py-1 text-xs text-ink focus:border-primary focus:outline-none"
              />
            </div>
            {staleProjectIds.length > 0 && (
              <div className="mb-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <p className="font-medium">
                  ⚠️ 当前套餐包含 {staleProjectIds.length} 个已删除或不存在的项目，请点击移除后再保存：
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {staleProjectIds.map((pid) => (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => toggleProject(pid)}
                      title="点击移除该已删除项目"
                      className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-xs font-medium text-amber-900 transition-colors hover:border-red-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <span>已删除项目 #{pid}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-line bg-bg p-2.5 sm:grid-cols-2">
              {filteredProjects.map((p) => {
                const checked = form.projectIds.includes(p.id);
                return (
                  <label
                    key={p.id}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                      checked
                        ? "border-primary bg-primary-soft/40 text-ink"
                        : "border-line bg-surface text-ink-soft hover:border-primary/40"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleProject(p.id)}
                        className="h-3.5 w-3.5 shrink-0 accent-primary"
                      />
                      <span className="truncate font-medium">{p.title}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted">
                      {p.status !== "published" && (
                        <span className="rounded bg-amber-100 px-1 text-amber-800">
                          未上架
                        </span>
                      )}
                      <span>{p.price || "—"}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              {saving ? "保存中..." : editingId ? "保存修改" : "创建套餐"}
            </button>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft hover:text-ink"
            >
              取消
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-muted">
          加载中...
        </div>
      ) : bundles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface py-14 text-center">
          <div className="text-3xl">🎁</div>
          <p className="mt-2 text-sm text-ink-soft">
            还没有配置套餐合集。创建后会自动展示在前台首页，帮助提升客单价。
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            + 创建第一个套餐
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {bundles.map((b) => (
            <div
              key={b.id}
              className="flex flex-col justify-between rounded-2xl border border-line bg-surface p-5 shadow-xs"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-semibold text-ink">
                        {b.title}
                      </h3>
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                          b.enabled
                            ? "bg-success/10 text-success"
                            : "bg-line text-muted"
                        }`}
                      >
                        {b.enabled ? "前台展示中" : "已隐藏"}
                      </span>
                      {(b.badge || b.savingsAmount > 0) && (
                        <span className="rounded-md bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-600">
                          {b.badge || `立省 ¥${b.savingsAmount}`}
                        </span>
                      )}
                    </div>
                    {b.subtitle && (
                      <p className="mt-1 text-xs text-muted">{b.subtitle}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-lg font-bold text-primary">
                      {b.price}
                    </div>
                    {b.computedOriginalPrice && (
                      <div className="text-xs text-muted line-through">
                        {b.computedOriginalPrice}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {b.projects.map((p) => (
                    <span
                      key={p.id}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-bg px-2 py-1 text-xs text-ink-soft"
                    >
                      <span>{p.title}</span>
                      {p.price && (
                        <span className="text-[11px] text-muted">{p.price}</span>
                      )}
                      {(p.status !== "published" || p.deleted_at) && (
                        <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-800">
                          {p.deleted_at ? "已删" : "下架"}
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
                <div className="flex items-center gap-3 text-muted">
                  <span>排序 {b.sortOrder}</span>
                  <span>
                    匹配套餐码库存：
                    <strong
                      className={
                        b.codeStock > 0 ? "text-success" : "text-amber-700"
                      }
                    >
                      {b.codeStock}
                    </strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/redeem-codes?bundleId=${b.id}&projectIds=${encodeURIComponent(b.projectIds.join(","))}`}
                    className="rounded-md border border-primary/40 bg-primary-soft/40 px-2.5 py-1 font-medium text-primary hover:border-primary hover:bg-primary-soft"
                  >
                    去生成套餐兑换码
                  </Link>
                  <button
                    type="button"
                    onClick={() => openEdit(b)}
                    className="rounded-md border border-line px-2.5 py-1 text-ink-soft hover:border-primary hover:text-primary"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleEnabled(b)}
                    className="rounded-md border border-line px-2.5 py-1 text-ink-soft hover:border-primary hover:text-primary"
                  >
                    {b.enabled ? "隐藏" : "展示"}
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(b)}
                    className="rounded-md border border-line px-2.5 py-1 text-red-600 hover:border-red-300 hover:bg-red-50"
                  >
                    删除
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
