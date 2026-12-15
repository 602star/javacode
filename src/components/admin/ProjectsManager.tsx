"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DetailEditor from "@/components/admin/DetailEditor";
import ImportExportPanel from "@/components/admin/ImportExportPanel";
import { emptyDetail, normalizeDetail, type ProjectDetail } from "@/lib/detail";

type ProjectRow = {
  id: string;
  title: string;
  summary: string;
  cover: string | null;
  tags: string[];
  category: string;
  views: number;
  price: string | null;
  sort_order?: number;
  video_id: string | null;
  status: string;
  updated_at: string;
  delivery_url: string | null;
  delivery_code: string | null;
  delivery_note: string | null;
  delivery_file: string | null;
  delivery_expire_days: number | null;
  delivery_max_downloads: number | null;
  demo_url: string | null;
  gallery: string[];
  detail: ProjectDetail;
  unused_codes_count?: number;
  active_grants_count?: number;
};

type CategoryOption = { slug: string; label: string };
type TagOption = { id: number; name: string };

const EMPTY_FORM = {
  title: "",
  summary: "",
  category: "featured",
  price: "",
  sortOrder: 0,
  tagsText: "",
  videoId: "",
  demoUrl: "",
  status: "draft",
  cover: "",
  gallery: [] as string[],
  deliveryUrl: "",
  deliveryCode: "",
  deliveryNote: "",
  deliveryFile: "",
  deliveryExpireDays: 0,
  deliveryMaxDownloads: 0,
  detail: emptyDetail(),
};

export default function ProjectsManager() {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [tagOptions, setTagOptions] = useState<TagOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deliveryUploading, setDeliveryUploading] = useState(false);
  const [error, setError] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // 拉数据到状态（供事件处理器 / 导入后刷新复用）
  const { refresh: load } = useFetchOnMount(
    async () => {
      const [pRes, cRes, tRes] = await Promise.all([
        fetch("/api/admin/projects"),
        fetch("/api/admin/categories"),
        fetch("/api/admin/tags"),
      ]);
      const pData = await pRes.json();
      const cData = await cRes.json();
      const tData = await tRes.json();
      return { projects: pData.projects || [], categories: cData.categories || [], tags: tData.tags || [] };
    },
    [],
    (data: { projects: ProjectRow[]; categories: CategoryOption[]; tags: TagOption[] }) => {
      setProjects(data.projects);
      setCategories(data.categories);
      setTagOptions(data.tags);
      setLoading(false);
    }
  );

  function openCreate() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, category: categories[0]?.slug ?? "featured" });
    setError("");
    setFormOpen(true);
  }

  function openEdit(p: ProjectRow) {
    setEditingId(p.id);
    setForm({
      title: p.title,
      summary: p.summary,
      category: p.category,
      price: p.price ?? "",
      sortOrder: p.sort_order ?? 0,
      tagsText: (p.tags || []).join(", "),
      videoId: p.video_id ?? "",
      demoUrl: p.demo_url ?? "",
      status: p.status,
      cover: p.cover ?? "",
      gallery: p.gallery ?? [],
      deliveryUrl: p.delivery_url ?? "",
      deliveryCode: p.delivery_code ?? "",
      deliveryNote: p.delivery_note ?? "",
      deliveryFile: p.delivery_file ?? "",
      deliveryExpireDays: p.delivery_expire_days ?? 0,
      deliveryMaxDownloads: p.delivery_max_downloads ?? 0,
      detail: normalizeDetail(p.detail),
    });
    setError("");
    setFormOpen(true);
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok) setForm((f) => ({ ...f, cover: data.url }));
      else setError(data.error || "上传失败");
    } catch {
      setError("上传失败，请重试");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  // 相册：支持一次多选，逐个上传后追加
  async function handleGalleryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploading(true);
    setError("");
    const added: string[] = [];
    try {
      for (const file of files) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
        const data = await res.json();
        if (res.ok) added.push(data.url);
        else setError(data.error || "部分图片上传失败");
      }
      if (added.length > 0) {
        setForm((f) => ({ ...f, gallery: [...f.gallery, ...added].slice(0, 20) }));
      }
    } catch {
      setError("上传失败，请重试");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleDeliveryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setDeliveryUploading(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("projectId", editingId ?? "");
      const res = await fetch("/api/admin/delivery-upload", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (res.ok) setForm((f) => ({ ...f, deliveryFile: data.path }));
      else setError(data.error || "上传失败");
    } catch {
      setError("上传失败，请重试");
    } finally {
      setDeliveryUploading(false);
      e.target.value = "";
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const payload = {
      title: form.title,
      summary: form.summary,
      category: form.category,
      price: form.price || null,
      sortOrder: form.sortOrder,
      cover: form.cover || null,
      gallery: form.gallery,
      tags: form.tagsText
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean),
      videoId: form.videoId || null,
      demoUrl: form.demoUrl || null,
      status: form.status,
      deliveryUrl: form.deliveryUrl || null,
      deliveryCode: form.deliveryCode || null,
      deliveryNote: form.deliveryNote || null,
      deliveryFile: form.deliveryFile || null,
      deliveryExpireDays: form.deliveryExpireDays,
      deliveryMaxDownloads: form.deliveryMaxDownloads,
      detail: form.detail,
    };
    try {
      const url = editingId
        ? `/api/admin/projects/${editingId}`
        : "/api/admin/projects";
      const res = await fetch(url, {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        setFormOpen(false);
        load();
      } else {
        setError(data.error || "保存失败");
      }
    } catch {
      setError("网络错误");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(p: ProjectRow) {
    const nextStatus = p.status === "published" ? "draft" : "published";
    if (nextStatus === "draft") {
      const notes: string[] = [];
      if ((p.unused_codes_count ?? 0) > 0) {
        notes.push(
          `• 还有 ${p.unused_codes_count} 个未使用兑换码，下架后将暂停核销（不扣码）`
        );
      }
      if ((p.active_grants_count ?? 0) > 0) {
        notes.push(
          `• 已有 ${p.active_grants_count} 个有效凭证，已购用户仍可正常下载与查看提取码`
        );
      }
      const msg =
        notes.length > 0
          ? `确定下架项目「${p.title}」？\n\n${notes.join("\n")}`
          : `确定下架项目「${p.title}」？下架后前台与 sitemap 将隐藏该项目。`;
      if (!confirm(msg)) return;
    } else {
      const hasDeliv = Boolean(
        p.delivery_file || p.delivery_url || p.delivery_code || p.delivery_note
      );
      if (
        !hasDeliv &&
        !confirm(
          `项目「${p.title}」尚未配置任何交付内容，用户兑换后将看不到下载信息。\n\n确定直接上架吗？`
        )
      ) {
        return;
      }
    }

    setTogglingId(p.id);
    try {
      const res = await fetch(`/api/admin/projects/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "切换状态失败，请重试");
        return;
      }
      load();
    } catch {
      alert("网络错误，请重试");
    } finally {
      setTogglingId(null);
    }
  }

  async function remove(p: ProjectRow) {
    if (!confirm(`确定删除项目「${p.title}」？该项目的兑换码也会一并删除。`)) {
      return;
    }
    const res = await fetch(`/api/admin/projects/${p.id}`, { method: "DELETE" });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || "删除失败，请重试");
      return;
    }
    load();
  }

  const inputCls =
    "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  const filteredProjects = projects.filter((p) => {
    if (statusFilter && p.status !== statusFilter) return false;
    if (catFilter && p.category !== catFilter) return false;
    const kw = searchQ.trim().toLowerCase();
    if (kw) {
      const hit =
        p.title.toLowerCase().includes(kw) ||
        p.id.toLowerCase().includes(kw) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(kw));
      if (!hit) return false;
    }
    return true;
  });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">项目管理</h1>
          <p className="mt-1 text-sm text-muted">
            共 {projects.length} 个项目
            {filteredProjects.length !== projects.length &&
              `（当前匹配 ${filteredProjects.length} 个）`}
          </p>
        </div>
        <button
          onClick={openCreate}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
        >
          ➕ 新增项目
        </button>
      </div>

      {/* 搜索与筛选栏 */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          placeholder="搜索标题 / ID / 标签..."
          aria-label="搜索项目"
          className="w-52 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink focus:border-primary focus:outline-none"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="按状态筛选"
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink-soft focus:border-primary focus:outline-none"
        >
          <option value="">全部状态</option>
          <option value="published">已发布</option>
          <option value="draft">草稿</option>
        </select>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          aria-label="按分类筛选"
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink-soft focus:border-primary focus:outline-none"
        >
          <option value="">全部分类</option>
          {categories.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.label}
            </option>
          ))}
        </select>
        {(searchQ || statusFilter || catFilter) && (
          <button
            type="button"
            onClick={() => {
              setSearchQ("");
              setStatusFilter("");
              setCatFilter("");
            }}
            className="text-xs text-primary hover:underline"
          >
            清空筛选
          </button>
        )}
      </div>

      <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">分类</th>
              <th className="px-4 py-3 font-medium">价格</th>
              <th className="px-4 py-3 font-medium">交付</th>
              <th className="px-4 py-3 font-medium">浏览量</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">更新时间</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : filteredProjects.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-muted">
                  暂无匹配项目
                </td>
              </tr>
            ) : (
              filteredProjects.map((p) => (
                <tr key={p.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {p.cover ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.cover}
                          alt=""
                          className="h-8 w-12 rounded object-cover"
                        />
                      ) : (
                        <span className="flex h-8 w-12 items-center justify-center rounded bg-bg text-xs text-muted">
                          无图
                        </span>
                      )}
                      <div>
                        <div className="font-medium text-ink">{p.title}</div>
                        <div className="mt-0.5 text-xs text-muted">
                          {(p.tags || []).join(" · ")}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    {categories.find((c) => c.slug === p.category)?.label ??
                      p.category}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{p.price || "—"}</td>
                  <td className="px-4 py-3">
                    {p.delivery_file ? (
                      <span className="rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                        站内托管
                      </span>
                    ) : p.delivery_url || p.delivery_note || p.delivery_code ? (
                      <span className="rounded-md bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                        外链
                      </span>
                    ) : (
                      <span className="rounded-md bg-line px-2 py-0.5 text-xs font-medium text-muted">
                        未配置
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    {p.views.toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                        p.status === "published"
                          ? "bg-success/10 text-success"
                          : "bg-line text-muted"
                      }`}
                    >
                      {p.status === "published" ? "已发布" : "草稿"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{p.updated_at}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => toggleStatus(p)}
                        disabled={togglingId === p.id}
                        className={`text-sm hover:underline disabled:opacity-50 ${
                          p.status === "published"
                            ? "text-amber-600"
                            : "text-success"
                        }`}
                      >
                        {togglingId === p.id
                          ? "处理中..."
                          : p.status === "published"
                            ? "下架"
                            : "上架"}
                      </button>
                      <a
                        href={`/project/${p.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-ink-soft hover:text-primary hover:underline"
                      >
                        预览
                      </a>
                      <button
                        onClick={() => openEdit(p)}
                        className="text-sm text-primary hover:underline"
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => remove(p)}
                        className="text-sm text-red-500 hover:underline"
                      >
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

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
          <div className="my-8 w-full max-w-3xl rounded-2xl bg-surface p-6 shadow-xl">
            <h2 className="font-display text-lg font-semibold text-ink">
              {editingId ? "编辑项目" : "新增项目"}
            </h2>
            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="pm-title" className="mb-1 block text-sm font-medium text-ink">
                  标题 *
                </label>
                <input
                  id="pm-title"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="pm-summary" className="mb-1 block text-sm font-medium text-ink">
                  简介
                </label>
                <textarea
                  id="pm-summary"
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                  rows={3}
                  className={inputCls}
                />
              </div>

              {/* 封面 */}
              <div>
                <span className="mb-1 block text-sm font-medium text-ink">封面图</span>
                <div className="flex items-center gap-3">
                  {form.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={form.cover}
                      alt=""
                      className="h-14 w-20 rounded border border-line object-cover"
                    />
                  ) : (
                    <span className="flex h-14 w-20 items-center justify-center rounded border border-dashed border-line text-xs text-muted">
                      无封面
                    </span>
                  )}
                  <div className="flex-1 space-y-2">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                      onChange={handleUpload}
                      disabled={uploading}
                      aria-label="上传封面图"
                      className="block w-full text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
                    />
                    <input
                      value={form.cover}
                      onChange={(e) => setForm({ ...form, cover: e.target.value })}
                      placeholder="或直接填写图片路径 /covers/xxx.png"
                      aria-label="封面图路径"
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>

              {/* 相册 */}
              <div>
                <span className="mb-1 block text-sm font-medium text-ink">
                  项目相册 <span className="font-normal text-muted">（多图，最多 20 张）</span>
                </span>
                {form.gallery.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {form.gallery.map((src, i) => (
                      <div key={`${src}-${i}`} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={src}
                          alt=""
                          className="h-16 w-24 rounded border border-line object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              gallery: f.gallery.filter((_, idx) => idx !== i),
                            }))
                          }
                          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-xs text-white"
                          title="移除"
                          aria-label={`移除第 ${i + 1} 张相册图`}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <input
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  onChange={handleGalleryUpload}
                  disabled={uploading}
                  aria-label="上传项目相册图片"
                  className="block w-full text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="pm-category" className="mb-1 block text-sm font-medium text-ink">
                    分类
                  </label>
                  <select
                    id="pm-category"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className={inputCls}
                  >
                    {categories.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="pm-price" className="mb-1 block text-sm font-medium text-ink">
                    价格
                  </label>
                  <input
                    id="pm-price"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="如 ¥99"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="pm-sort" className="mb-1 block text-sm font-medium text-ink">
                    置顶权重 <span className="font-normal text-muted">（越大越靠前）</span>
                  </label>
                  <input
                    id="pm-sort"
                    type="number"
                    min={0}
                    max={100000}
                    value={form.sortOrder}
                    onChange={(e) =>
                      setForm({ ...form, sortOrder: Number(e.target.value) || 0 })
                    }
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="pm-tags" className="mb-1 block text-sm font-medium text-ink">
                  技术栈标签（逗号分隔）
                </label>
                <input
                  id="pm-tags"
                  value={form.tagsText}
                  onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
                  placeholder="SpringBoot, Vue3, 小程序"
                  list="known-tags"
                  className={inputCls}
                />
                <datalist id="known-tags">
                  {tagOptions.map((t) => (
                    <option key={t.id} value={t.name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pm-video" className="mb-1 block text-sm font-medium text-ink">
                    B 站视频 ID
                  </label>
                  <input
                    id="pm-video"
                    value={form.videoId}
                    onChange={(e) => setForm({ ...form, videoId: e.target.value })}
                    placeholder="BVxxxx"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="pm-status" className="mb-1 block text-sm font-medium text-ink">
                    状态
                  </label>
                  <select
                    id="pm-status"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className={inputCls}
                  >
                    <option value="published">发布</option>
                    <option value="draft">草稿</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="pm-demo" className="mb-1 block text-sm font-medium text-ink">
                  在线演示地址
                </label>
                <input
                  id="pm-demo"
                  value={form.demoUrl}
                  onChange={(e) => setForm({ ...form, demoUrl: e.target.value })}
                  placeholder="https://demo.example.com/xxx"
                  className={inputCls}
                />
                <p className="mt-1 text-xs text-muted">
                  填写后项目页会显示「查看在线演示」按钮（仅支持 http/https）。
                </p>
              </div>

              {/* 交付内容 */}
              <div className="rounded-xl border border-line bg-bg p-4">
                <h3 className="text-sm font-semibold text-ink">📦 交付内容</h3>
                <p className="mt-1 text-xs text-muted">
                  兑换成功后通过限时下载链接发放。优先使用「站内托管文件」，防护更强。
                </p>

                <div className="mt-3 space-y-3">
                  {/* 站内托管 */}
                  <div className="rounded-lg border border-line bg-surface p-3">
                    <div className="text-xs font-medium text-ink">
                      站内托管交付文件（推荐）
                    </div>
                    {form.deliveryFile ? (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-bg px-3 py-2">
                        <span className="truncate font-mono text-xs text-ink">
                          {form.deliveryFile}
                        </span>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, deliveryFile: "" })}
                          className="shrink-0 text-xs text-red-500 hover:underline"
                        >
                          移除
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-muted">
                        未上传。上传后下载走本站凭证链接，网盘地址不外泄。
                      </p>
                    )}
                    <input
                      type="file"
                      accept=".zip,.rar,.7z,.tar,.gz,.pdf,.txt,.md,.sql"
                      onChange={handleDeliveryUpload}
                      disabled={deliveryUploading}
                      aria-label="上传站内托管交付文件"
                      className="mt-2 block w-full text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
                    />
                    {deliveryUploading && (
                      <p className="mt-1 text-xs text-muted">上传中，请勿关闭…</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="pm-delivery-url" className="mb-1 block text-xs font-medium text-ink-soft">
                      下载 / 网盘地址（外链，可选）
                    </label>
                    <input
                      id="pm-delivery-url"
                      value={form.deliveryUrl}
                      onChange={(e) =>
                        setForm({ ...form, deliveryUrl: e.target.value })
                      }
                      placeholder="https://pan.example.com/s/xxxx"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="pm-delivery-code" className="mb-1 block text-xs font-medium text-ink-soft">
                      提取码
                    </label>
                    <input
                      id="pm-delivery-code"
                      value={form.deliveryCode}
                      onChange={(e) =>
                        setForm({ ...form, deliveryCode: e.target.value })
                      }
                      placeholder="如 ab12"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="pm-delivery-note" className="mb-1 block text-xs font-medium text-ink-soft">
                      交付说明
                    </label>
                    <textarea
                      id="pm-delivery-note"
                      value={form.deliveryNote}
                      onChange={(e) =>
                        setForm({ ...form, deliveryNote: e.target.value })
                      }
                      rows={2}
                      placeholder="含源码 + 数据库脚本；解压密码 xxxx"
                      className={inputCls}
                    />
                  </div>

                  {/* 防护策略 */}
                  <div className="grid grid-cols-2 gap-4 border-t border-line pt-3">
                    <div>
                      <label htmlFor="pm-expire-mode" className="mb-1 block text-xs font-medium text-ink-soft">
                        下载链接有效期
                      </label>
                      <select
                        id="pm-expire-mode"
                        value={
                          form.deliveryExpireDays < 0
                            ? "never"
                            : form.deliveryExpireDays === 0
                              ? "default"
                              : "custom"
                        }
                        onChange={(e) => {
                          const v = e.target.value;
                          setForm({
                            ...form,
                            deliveryExpireDays:
                              v === "never" ? -1 : v === "default" ? 0 : 30,
                          });
                        }}
                        className={inputCls}
                      >
                        <option value="default">跟随站点默认</option>
                        <option value="never">永久有效</option>
                        <option value="custom">自定义天数</option>
                      </select>
                      {form.deliveryExpireDays > 0 && (
                        <input
                          type="number"
                          min={1}
                          aria-label="自定义有效天数"
                          value={form.deliveryExpireDays}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              deliveryExpireDays: Math.max(
                                1,
                                Number(e.target.value) || 1
                              ),
                            })
                          }
                          className={`${inputCls} mt-2`}
                          placeholder="天数"
                        />
                      )}
                    </div>
                    <div>
                      <label htmlFor="pm-max-downloads" className="mb-1 block text-xs font-medium text-ink-soft">
                        下载次数上限（0 = 不限）
                      </label>
                      <input
                        id="pm-max-downloads"
                        type="number"
                        min={0}
                        value={form.deliveryMaxDownloads}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            deliveryMaxDownloads: Math.max(
                              0,
                              Number(e.target.value) || 0
                            ),
                          })
                        }
                        className={inputCls}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 详情内容模块 */}
              <DetailEditor
                value={form.detail}
                onChange={(detail) => setForm({ ...form, detail })}
              />
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft transition-colors hover:bg-bg"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving || !form.title.trim()}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
                >
                  {saving ? "保存中..." : "保存"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ImportExportPanel onImported={load} />
    </div>
  );
}
