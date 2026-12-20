"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import ImportExportPanel from "@/components/admin/ImportExportPanel";
import {
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  fmtBytes,
  isImageFile,
  isVideoFile,
  uploadMedia,
} from "@/lib/media-upload-client";
import {
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
} from "@/lib/delivery";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import { emptyDetail, normalizeDetail } from "@/lib/detail";
import ProjectChangelogModal from "./projects/ProjectChangelogModal";
import ProjectFormModal from "./projects/ProjectFormModal";
import { BulkTags } from "./projects/ProjectListEditors";
import { codeKey, duplicateCodes, missingContent, missingLabels, sortProjects } from "./projects/project-list";
import ProjectTable from "./projects/ProjectTable";
import {
  EMPTY_FORM,
  MAX_GALLERY_COUNT,
  type CategoryOption,
  type ProjectRow,
  type TagOption,
} from "./projects/types";

export default function ProjectsManager({
  initialQuery = "",
  initialStatus = "",
  initialOpsFilter = "",
}: {
  initialQuery?: string;
  initialStatus?: string;
  initialOpsFilter?: string;
}) {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [tagOptions, setTagOptions] = useState<TagOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [formTab, setFormTab] = useState<"basic" | "detail" | "delivery">("basic");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [initialSnapshot, setInitialSnapshot] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [galleryProgress, setGalleryProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [mediaPct, setMediaPct] = useState<number | null>(null);
  const [videoUploading, setVideoUploading] = useState(false);
  const [deliveryUploading, setDeliveryUploading] = useState(false);
  const [error, setError] = useState("");
  const [searchQ, setSearchQ] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [contentFilter, setContentFilter] = useState("");
  const [order, setOrder] = useState("");
  const [ageFilter, setAgeFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [opsFilter, setOpsFilter] = useState<"" | "no_delivery" | "no_stock" | "no_code">(
    initialOpsFilter === "no_delivery" || initialOpsFilter === "no_stock" || initialOpsFilter === "no_code"
      ? initialOpsFilter
      : ""
  );
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkCat, setBulkCat] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // 更新日志弹窗
  const [changelogProj, setChangelogProj] = useState<{ id: string; title: string; internal: boolean } | null>(null);

  // 外链死链巡检
  const { toast, confirmDialog } = useAdminFeedback();
  const [viewMode, setViewMode] = useState<"active" | "trash">("active");
  const [trashCount, setTrashCount] = useState(0);
  const [checkingLinks, setCheckingLinks] = useState(false);
  const [linkReport, setLinkReport] = useState<{
    total: number;
    failed: Array<{
      projectId: string;
      projectTitle: string;
      kind: string;
      label: string;
      url: string;
      reason: string;
    }>;
  } | null>(null);

  // 拉数据到状态（供事件处理器 / 导入后刷新复用）
  const { refresh: load } = useFetchOnMount(
    async () => {
      const [pRes, cRes, tRes] = await Promise.all([
        fetch(
          viewMode === "trash"
            ? "/api/admin/projects?trash=1"
            : "/api/admin/projects"
        ),
        fetch("/api/admin/categories"),
        fetch("/api/admin/tags"),
      ]);
      const pData = await pRes.json();
      const cData = await cRes.json();
      const tData = await tRes.json();
      return {
        projects: pData.projects || [],
        trashCount: Number(pData.trashCount ?? 0),
        categories: cData.categories || [],
        tags: tData.tags || [],
      };
    },
    [viewMode],
    (data: {
      projects: ProjectRow[];
      trashCount: number;
      categories: CategoryOption[];
      tags: TagOption[];
    }) => {
      setProjects(data.projects);
      setTrashCount(data.trashCount);
      setCategories(data.categories);
      setTagOptions(data.tags);
      setSelectedIds([]);
      setLoading(false);
    }
  );

  const refreshScheduled = useEffectEvent(load);
  // 依据服务器返回的剩余秒数刷新，避免浏览器和站点时区不同。
  useEffect(() => {
    const upcoming = projects.filter((p) => p.listing_state === "scheduled" && p.schedule_seconds);
    if (!upcoming.length) return;
    const seconds = Math.min(...upcoming.map((p) => p.schedule_seconds!));
    const timer = window.setTimeout(() => refreshScheduled(), Math.min((seconds + 1) * 1000, 2147483647));
    return () => window.clearTimeout(timer);
  }, [projects]);

  const isDirty = formOpen && JSON.stringify(form) !== initialSnapshot;

  const DRAFT_KEY = editingId ? `cn_proj_draft_${editingId}` : "cn_proj_draft_new";

  useEffect(() => {
    if (!isDirty) return;
    // 自动暂存草稿到 localStorage，防止编辑长表单时会话过期或误关页面丢稿
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...form, internalCode: "", adminNote: "", sourceName: "", sourceDir: "", repoUrl: "", cost: "" }));
    } catch {
      // ignore quota errors
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty, DRAFT_KEY, form]);

  async function closeModal() {
    if (deliveryUploading) {
      const ok = await confirmDialog({
        title: "中止上传并关闭",
        message: "交付文件仍在上传中，确定中止上传并关闭吗？",
        danger: true,
        confirmText: "中止并关闭",
      });
      if (!ok) return;
    }
    if (isDirty) {
      const ok = await confirmDialog({
        title: "放弃未保存的修改",
        message: "有尚未保存的修改，确定放弃并关闭吗？",
        danger: true,
        confirmText: "放弃并关闭",
      });
      if (!ok) return;
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
    }
    setDeliveryUploading(false);
    setRestoredDraft(false);
    setFormOpen(false);
  }

  function discardDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
    const init = {
      ...EMPTY_FORM,
      category: categories[0]?.slug ?? "featured",
      detail: emptyDetail(),
    };
    setForm(init);
    setInitialSnapshot(JSON.stringify(init));
    setRestoredDraft(false);
    toast("已清空草稿", "info");
  }

  function moveGallery(from: number, to: number) {
    setForm((f) => {
      if (to < 0 || to >= f.gallery.length || from === to) return f;
      const next = [...f.gallery];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return { ...f, gallery: next };
    });
  }

  function openCreate() {
    const init = {
      ...EMPTY_FORM,
      category: categories[0]?.slug ?? "featured",
      detail: emptyDetail(),
    };
    let nextForm = init;
    let didRestore = false;
    try {
      const saved = localStorage.getItem("cn_proj_draft_new");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          nextForm = {
            ...init,
            ...parsed,
            gallery: Array.isArray(parsed.gallery) ? parsed.gallery : init.gallery,
            deliveryFiles: Array.isArray(parsed.deliveryFiles)
              ? parsed.deliveryFiles
              : init.deliveryFiles,
            deliveryLinks: Array.isArray(parsed.deliveryLinks)
              ? parsed.deliveryLinks
              : init.deliveryLinks,
            detail: normalizeDetail(parsed.detail),
          };
          didRestore = JSON.stringify(nextForm) !== JSON.stringify(init);
        }
      }
    } catch {
      // ignore invalid draft JSON
    }
    setEditingId(null);
    setForm(nextForm);
    setInitialSnapshot(JSON.stringify(init));
    setRestoredDraft(didRestore);
    setFormTab("basic");
    setError("");
    setFormOpen(true);
  }

  function openEdit(p: ProjectRow) {
    const init = {
      title: p.title,
      sourceName: p.source_name ?? "",
      sourceDir: p.source_dir ?? "",
      repoUrl: p.repo_url ?? "",
      cost: p.cost_cents == null ? "" : (p.cost_cents / 100).toFixed(2),
      internalCode: p.internal_code ?? "",
      adminNote: p.admin_note ?? "",
      summary: p.summary,
      category: p.category,
      price: p.price ?? "",
      promoPrice: p.promo_price ?? "",
      promoEndsAt: p.promo_ends_at
        ? p.promo_ends_at.replace(" ", "T").slice(0, 16)
        : "",
      sortOrder: p.sort_order ?? 0,
      tagsText: (p.tags || []).join(", "),
      videoId: p.video_id ?? "",
      demoUrl: p.demo_url ?? "",
      purchaseUrl: p.purchase_url ?? "",
      status: p.status,
      cover: p.cover ?? "",
      gallery: p.gallery ?? [],
      deliveryNote: p.delivery_note ?? "",
      deliveryFiles: normalizeDeliveryFiles(p.delivery_files, p.delivery_file),
      deliveryLinks: normalizeDeliveryLinks(
        p.delivery_links,
        p.delivery_url,
        p.delivery_code
      ),
      deliveryExpireDays: p.delivery_expire_days ?? 0,
      deliveryMaxDownloads: p.delivery_max_downloads ?? 0,
      detail: normalizeDetail(p.detail),
    };
    setEditingId(p.id);
    setForm(init);
    setInitialSnapshot(JSON.stringify(init));
    setRestoredDraft(false);
    setFormTab("basic");
    setError("");
    setFormOpen(true);
  }

  /** 一键复制项目：预填结构、标签、详情与交付配置，状态默认草稿 */
  function openClone(p: ProjectRow) {
    const init = {
      title: `${p.title}（副本）`,
      sourceName: "", sourceDir: "", repoUrl: "", cost: "",
      internalCode: "",
      adminNote: "",
      summary: p.summary,
      category: p.category,
      price: p.price ?? "",
      promoPrice: "",
      promoEndsAt: "",
      sortOrder: p.sort_order ?? 0,
      tagsText: (p.tags || []).join(", "),
      videoId: p.video_id ?? "",
      demoUrl: p.demo_url ?? "",
      purchaseUrl: p.purchase_url ?? "",
      status: "draft",
      cover: p.cover ?? "",
      gallery: p.gallery ?? [],
      deliveryNote: p.delivery_note ?? "",
      deliveryFiles: normalizeDeliveryFiles(p.delivery_files, p.delivery_file),
      deliveryLinks: normalizeDeliveryLinks(
        p.delivery_links,
        p.delivery_url,
        p.delivery_code
      ),
      deliveryExpireDays: p.delivery_expire_days ?? 0,
      deliveryMaxDownloads: p.delivery_max_downloads ?? 0,
      detail: normalizeDetail(p.detail),
    };
    setEditingId(null);
    setForm(init);
    setInitialSnapshot("");
    setRestoredDraft(false);
    setFormTab("basic");
    setError("");
    setFormOpen(true);
  }

  function openChangelog(p: ProjectRow, internal = true) {
    setChangelogProj({ id: p.id, title: p.title, internal });
  }

  async function checkLinks() {
    setCheckingLinks(true);
    setLinkReport(null);
    try {
      const res = await fetch("/api/admin/projects/check-links", {
        method: "POST",
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setLinkReport({ total: d.total ?? 0, failed: d.failed ?? [] });
      } else {
        toast(d.error || "巡检失败", "error");
      }
    } finally {
      setCheckingLinks(false);
    }
  }

  async function runBulk(
    action: "publish" | "unpublish" | "set_category",
    category?: string
  ) {
    if (selectedIds.length === 0) return;
    const label =
      action === "publish"
        ? "批量上架"
        : action === "unpublish"
          ? "批量下架"
          : `批量迁移至分类「${categories.find((c) => c.slug === category)?.label ?? category}」`;
    const ok = await confirmDialog({
      title: label,
      message: `确定对已选中的 ${selectedIds.length} 个项目执行「${label}」？`,
      confirmText: "确认执行",
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/admin/projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, action, category }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast(d.error || "批量操作失败", "error");
        return;
      }
      toast(`${label}成功`);
      setSelectedIds([]);
      setBulkCat("");
      load();
    } finally {
      setBulkBusy(false);
    }
  }

  async function runTrashBulk(action: "bulk_restore" | "bulk_purge") {
    if (selectedIds.length === 0) return;
    const isPurge = action === "bulk_purge";
    const ok = await confirmDialog({
      title: isPurge ? "批量彻底删除（不可恢复）" : "批量恢复项目",
      message: isPurge
        ? `确定永久彻底删除已选中的 ${selectedIds.length} 个回收站项目？\n\n此操作将撤销名下凭证、清空兑换码/评价/工单，并删除磁盘上专属托管文件，无法恢复！`
        : `确定恢复已选中的 ${selectedIds.length} 个项目？\n\n恢复后不会自动上架，确认无误后可重新上架。`,
      danger: isPurge,
      confirmText: isPurge ? "彻底删除" : "确认恢复",
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/admin/projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, action }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(d.error || (isPurge ? "批量彻底删除失败" : "批量恢复失败"), "error");
        return;
      }
      toast(
        isPurge
          ? `已彻底删除 ${d.affected ?? selectedIds.length} 个项目`
          : `已恢复 ${d.affected ?? selectedIds.length} 个项目（当前未上架）`
      );
      setSelectedIds([]);
      load();
    } finally {
      setBulkBusy(false);
    }
  }

  async function uploadCoverFile(file: File) {
    if (!isImageFile(file)) {
      setError("请选择 PNG / JPG / WEBP / GIF / AVIF 图片");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError(`图片「${file.name || "剪贴板图片"}」超过 ${fmtBytes(MAX_IMAGE_BYTES)} 限制`);
      return;
    }
    setUploading(true);
    setError("");
    try {
      const { url } = await uploadMedia(file, "image", (l, t) =>
        setMediaPct(Math.round((l / t) * 100))
      );
      if (url) setForm((f) => ({ ...f, cover: url }));
    } catch (e) {
      setError(e instanceof Error && e.message !== "network" ? e.message : "上传失败，请重试");
    } finally {
      setUploading(false);
      setMediaPct(null);
    }
  }

  // 相册：图片 / 视频混排，支持多选 / 拖拽 / 粘贴；大文件自动分片，显示逐个文件进度
  async function uploadGalleryFiles(rawFiles: File[]) {
    const remaining = MAX_GALLERY_COUNT - form.gallery.length;
    if (remaining <= 0) {
      setError(`项目相册最多 ${MAX_GALLERY_COUNT} 项，请先移除部分内容`);
      return;
    }
    const valid: File[] = [];
    const skipped: string[] = [];
    for (const file of rawFiles) {
      const video = isVideoFile(file);
      if (!video && !isImageFile(file)) {
        skipped.push(`${file.name || "文件"}（非图片/视频）`);
        continue;
      }
      const limit = video ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (file.size > limit) {
        skipped.push(`${file.name || "文件"}（超过 ${fmtBytes(limit)}）`);
        continue;
      }
      valid.push(file);
    }
    const batch = valid.slice(0, remaining);
    if (valid.length > remaining) {
      skipped.push(`超出 ${MAX_GALLERY_COUNT} 项上限，已忽略 ${valid.length - remaining} 个`);
    }
    if (batch.length === 0) {
      if (skipped.length > 0) setError(`未上传：${skipped.join("；")}`);
      return;
    }

    setUploading(true);
    setGalleryProgress({ done: 0, total: batch.length });
    setError(skipped.length > 0 ? `已跳过：${skipped.join("；")}` : "");
    const added: string[] = [];
    try {
      for (let i = 0; i < batch.length; i++) {
        setMediaPct(0);
        try {
          const { url } = await uploadMedia(
            batch[i],
            isVideoFile(batch[i]) ? "video" : "image",
            (l, t) => setMediaPct(Math.round((l / t) * 100))
          );
          if (url) added.push(url);
        } catch (e) {
          setError(e instanceof Error && e.message !== "network" ? e.message : "部分文件上传失败");
        }
        setGalleryProgress({ done: i + 1, total: batch.length });
      }
      if (added.length > 0) {
        setForm((f) => ({
          ...f,
          gallery: [...f.gallery, ...added].slice(0, MAX_GALLERY_COUNT),
        }));
      }
    } finally {
      setUploading(false);
      setGalleryProgress(null);
      setMediaPct(null);
    }
  }

  // 演示视频：本地上传（分片，最大 10GB），完成后自动填入站内地址
  async function uploadDemoVideo(file: File) {
    if (!isVideoFile(file)) {
      setError("请选择 MP4 / WebM / MOV / M4V 视频文件");
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setError(`视频超过 ${fmtBytes(MAX_VIDEO_BYTES)} 限制`);
      return;
    }
    setVideoUploading(true);
    setUploading(true);
    setMediaPct(0);
    setError("");
    try {
      const { url } = await uploadMedia(file, "video", (l, t) =>
        setMediaPct(Math.round((l / t) * 100))
      );
      if (url) setForm((f) => ({ ...f, videoId: url }));
    } catch (e) {
      setError(e instanceof Error && e.message !== "network" ? e.message : "视频上传失败，请重试");
    } finally {
      setVideoUploading(false);
      setUploading(false);
      setMediaPct(null);
    }
  }

  // 支持在「基本信息」页直接 Ctrl+V / Cmd+V 粘贴截图
  function handleBasicPaste(e: React.ClipboardEvent) {
    if (uploading) return;
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgFiles = items
      .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
      .map((it) => it.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (imgFiles.length === 0) return;
    e.preventDefault();
    if (!form.cover && imgFiles.length === 1) {
      void uploadCoverFile(imgFiles[0]);
    } else {
      void uploadGalleryFiles(imgFiles);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const payload = {
      title: form.title,
      sourceName: form.sourceName,
      sourceDir: form.sourceDir,
      repoUrl: form.repoUrl,
      cost: form.cost,
      internalCode: form.internalCode,
      adminNote: form.adminNote,
      summary: form.summary,
      category: form.category,
      price: form.price || null,
      promoPrice: form.promoPrice || null,
      promoEndsAt: form.promoEndsAt || null,
      sortOrder: form.sortOrder,
      cover: form.cover || null,
      gallery: form.gallery,
      tags: form.tagsText
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean),
      videoId: form.videoId || null,
      demoUrl: form.demoUrl || null,
      purchaseUrl: form.purchaseUrl || null,
      status: form.status,
      deliveryNote: form.deliveryNote || null,
      deliveryFiles: form.deliveryFiles,
      deliveryLinks: form.deliveryLinks,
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
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          // ignore
        }
        setRestoredDraft(false);
        setFormOpen(false);
        toast(editingId ? "项目已保存" : "项目已创建");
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
    const scheduled = p.listing_state === "scheduled";
    if (scheduled) {
      if (!(await confirmDialog({
        title: "取消定时上架",
        message: `取消「${p.title}」在 ${p.publish_at} 的上架计划？`,
        confirmText: "取消定时上架",
      }))) return;
    } else if (nextStatus === "draft") {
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
      const ok = await confirmDialog({
        title: "确认下架",
        message: msg,
        danger: true,
        confirmText: "确认下架",
      });
      if (!ok) return;
    } else {
      const fCount = normalizeDeliveryFiles(p.delivery_files, p.delivery_file).length;
      const lCount = normalizeDeliveryLinks(
        p.delivery_links,
        p.delivery_url,
        p.delivery_code
      ).length;
      const hasDeliv = Boolean(
        fCount > 0 || lCount > 0 || p.delivery_code || p.delivery_note
      );
      if (!hasDeliv) {
        const ok = await confirmDialog({
          title: "尚未配置交付内容",
          message: `项目「${p.title}」尚未配置任何交付内容，用户兑换后将看不到下载信息。\n\n确定直接上架吗？`,
          confirmText: "直接上架",
        });
        if (!ok) return;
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
        toast(err.error || "切换状态失败，请重试", "error");
        return;
      }
      toast(scheduled ? "已取消定时上架" : nextStatus === "published" ? `已上架「${p.title}」` : `已下架「${p.title}」`);
      load();
    } catch {
      toast("网络错误，请重试", "error");
    } finally {
      setTogglingId(null);
    }
  }

  // 导出单个项目：json（仅数据）或 zip（含站内图片/视频）；浏览器直接下载，不整体读入内存
  function exportOne(p: ProjectRow, format: "json" | "zip") {
    const a = document.createElement("a");
    a.href = `/api/admin/projects/export?ids=${encodeURIComponent(p.id)}&format=${format}`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function remove(p: ProjectRow) {
    const ok = await confirmDialog({
      title: "移入回收站",
      message: `确定将项目「${p.title}」移入回收站？\n\n项目将自动下架，历史兑换码、凭证和磁盘文件会保留，可随时在「回收站」一键恢复。`,
      danger: true,
      confirmText: "移入回收站",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/projects/${p.id}`, { method: "DELETE" });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast(err.error || "操作失败，请重试", "error");
      return;
    }
    toast(`已将「${p.title}」移入回收站`);
    load();
  }

  async function restoreProject(p: ProjectRow) {
    const res = await fetch(`/api/admin/projects/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore" }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast(err.error || "恢复失败", "error");
      return;
    }
    toast(`已恢复项目「${p.title}」（未上架）`);
    load();
  }

  async function purgeProject(p: ProjectRow) {
    const ok = await confirmDialog({
      title: "彻底删除项目（不可恢复）",
      message: `确定永久彻底删除「${p.title}」？\n\n此操作会撤销其名下凭证、清空兑换码/评价/工单，并删除磁盘上该项目的专属托管文件，无法恢复！`,
      danger: true,
      confirmText: "彻底删除",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/projects/${p.id}?permanent=1`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast(err.error || "彻底删除失败", "error");
      return;
    }
    toast(`已彻底删除项目「${p.title}」`);
    load();
  }

  const duplicates = duplicateCodes(projects);
  const filteredProjects = sortProjects(projects.filter((p) => {
    if (contentFilter === "duplicate" && !duplicates.has(codeKey(p.internal_code))) return false;
    if (contentFilter && contentFilter !== "duplicate") {
      const missing = missingContent(p);
      if (contentFilter === "any" ? !missing.length : !missing.includes(contentFilter)) return false;
    }
    if (statusFilter && p.listing_state !== statusFilter) return false;
    if (ageFilter === "none" && p.version_at) return false;
    if (ageFilter && ageFilter !== "none" &&
        (p.version_days === null || p.version_days < Number(ageFilter))) return false;
    if (catFilter && p.category !== catFilter) return false;
    if (opsFilter === "no_code" && p.internal_code) return false;
    if (opsFilter === "no_delivery") {
      const fCount = normalizeDeliveryFiles(p.delivery_files, p.delivery_file).length;
      const lCount = normalizeDeliveryLinks(
        p.delivery_links,
        p.delivery_url,
        p.delivery_code
      ).length;
      if (fCount > 0 || lCount > 0 || p.delivery_note || p.delivery_code) {
        return false;
      }
    } else if (opsFilter === "no_stock") {
      if ((p.unused_codes_count ?? 0) > 0) return false;
    }
    const kw = searchQ.trim().toLowerCase();
    if (kw) {
      const hit =
        p.title.toLowerCase().includes(kw) ||
        p.id.toLowerCase().includes(kw) ||
        p.internal_code?.toLowerCase().includes(kw) ||
        p.admin_note?.toLowerCase().includes(kw) ||
        p.source_name?.toLowerCase().includes(kw) ||
        p.source_dir?.toLowerCase().includes(kw) ||
        p.repo_url?.toLowerCase().includes(kw) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(kw));
      if (!hit) return false;
    }
    return true;
  }), order);

  const allFilteredSelected =
    filteredProjects.length > 0 &&
    filteredProjects.every((p) => selectedIds.includes(p.id));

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
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={checkingLinks}
            onClick={checkLinks}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
          >
            {checkingLinks ? "巡检中..." : "🔗 巡检外链"}
          </button>
          <button
            onClick={openCreate}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            ➕ 新增项目
          </button>
        </div>
      </div>

      {linkReport && (
        <div
          className={`mt-4 rounded-xl border px-4 py-3 text-xs ${
            linkReport.failed.length === 0
              ? "border-success/30 bg-success/10 text-success"
              : "border-amber-300 bg-amber-50 text-amber-900"
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-semibold">
            <span>
              {linkReport.failed.length === 0
                ? `✓ 外链巡检完成：已检测 ${linkReport.total} 条外链与演示地址，全部可正常访问`
                : `⚠️ 外链巡检完成（共 ${linkReport.total} 条）：发现 ${linkReport.failed.length} 条异常链接`}
            </span>
            <button
              type="button"
              onClick={() => setLinkReport(null)}
              className="text-muted hover:text-ink"
            >
              关闭
            </button>
          </div>
          {linkReport.failed.length > 0 && (
            <ul className="mt-2 space-y-1">
              {linkReport.failed.map((f, idx) => (
                <li key={idx} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{f.projectTitle}</span>
                  <span className="rounded bg-white px-1.5 py-0.5 text-[11px]">
                    {f.label}
                  </span>
                  <span className="text-red-600">{f.reason}</span>
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate underline opacity-75"
                  >
                    {f.url}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 列表 / 回收站切换 */}
      <div className="mt-4 flex items-center gap-2 border-b border-line">
        <button
          type="button"
          onClick={() => {
            setViewMode("active");
            setSelectedIds([]);
          }}
          className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
            viewMode === "active"
              ? "border-primary text-primary"
              : "border-transparent text-muted hover:text-ink"
          }`}
        >
          📦 项目列表
        </button>
        <button
          type="button"
          onClick={() => {
            setViewMode("trash");
            setSelectedIds([]);
          }}
          className={`-mb-px flex items-center gap-1.5 border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
            viewMode === "trash"
              ? "border-red-500 text-red-600"
              : "border-transparent text-muted hover:text-ink"
          }`}
        >
          <span>🗑️ 回收站</span>
          {trashCount > 0 && (
            <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-600">
              {trashCount}
            </span>
          )}
        </button>
      </div>

      {/* 搜索与筛选栏 */}
      <div onChange={() => setSelectedIds([])} className="mt-4 flex flex-wrap items-center gap-2">
        <input
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          placeholder="标题、ID、标签、编码、备注、来源"
          aria-label="搜索项目"
          className="w-64 max-w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink focus:border-primary focus:outline-none"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="按状态筛选"
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink-soft focus:border-primary focus:outline-none"
        >
          <option value="">全部状态</option>
          <option value="published">已上架</option>
          <option value="offline">已下架</option>
          <option value="scheduled">定时待上架</option>
          <option value="draft">草稿</option>
        </select>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          aria-label="按分类筛选"
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink-soft focus:border-primary focus:outline-none"
        >
          <option value="">全部分类</option>
          {categories.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.label}
            </option>
          ))}
        </select>
        <select
          value={opsFilter}
          onChange={(e) =>
            setOpsFilter(e.target.value as "" | "no_delivery" | "no_stock" | "no_code")
          }
          aria-label="按运营检查筛选"
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink-soft focus:border-primary focus:outline-none"
        >
          <option value="">全部运营检查</option>
          <option value="no_code">未填内部编码</option>
          <option value="no_delivery">未配置交付</option>
          <option value="no_stock">无可用兑换码</option>
        </select>
        <select
          value={ageFilter}
          onChange={(e) => setAgeFilter(e.target.value)}
          aria-label="按公开版本更新间隔筛选"
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink-soft"
        >
          <option value="">全部版本记录</option>
          <option value="none">无公开版本记录</option>
          {[30, 90, 180, 365].map((days) => (
            <option key={days} value={days}>≥{days} 天未发版</option>
          ))}
        </select>
        <select value={contentFilter} onChange={(e) => setContentFilter(e.target.value)}
          aria-label="项目完整度检查" className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink-soft">
          <option value="">完整度与编码</option>
          <option value="any">资料不完整</option>
          {missingLabels.map((label) => <option key={label}>{label}</option>)}
          <option value="duplicate">内部编码重复</option>
        </select>
        <select value={order} onChange={(e) => setOrder(e.target.value)}
          aria-label="项目排序" className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink-soft">
          <option value="">默认排序</option>
          <option value="views-desc">浏览量降序</option>
          <option value="views-asc">浏览量升序</option>
          <option value="price-desc">售价降序</option>
          <option value="price-asc">售价升序</option>
          <option value="stock-desc">库存降序</option>
          <option value="stock-asc">库存升序</option>
          <option value="updated-desc">最近更新</option>
          <option value="updated-asc">最早更新</option>
        </select>
        {(searchQ || statusFilter || catFilter || opsFilter || ageFilter || contentFilter || order) && (
          <button
            type="button"
            onClick={() => {
              setSelectedIds([]);
              setSearchQ("");
              setStatusFilter("");
              setAgeFilter("");
              setContentFilter("");
              setOrder("");
              setCatFilter("");
              setOpsFilter("");
            }}
            className="text-xs text-primary hover:underline"
          >
            清空筛选
          </button>
        )}
      </div>

      {/* 批量操作条 */}
      {selectedIds.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft/30 px-4 py-2.5 text-xs">
          <span className="font-semibold text-ink">
            已选 {selectedIds.length} 个项目
          </span>
          {viewMode === "trash" ? (
            <>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => runTrashBulk("bulk_restore")}
                className="rounded-md bg-success px-2.5 py-1 font-medium text-white hover:opacity-90 disabled:opacity-40"
              >
                批量恢复
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => runTrashBulk("bulk_purge")}
                className="rounded-md bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-40"
              >
                批量彻底删除
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => runBulk("publish")}
                className="rounded-md bg-success px-2.5 py-1 font-medium text-white hover:opacity-90 disabled:opacity-40"
              >
                批量上架
              </button>
              <BulkTags ids={selectedIds} options={tagOptions} busy={bulkBusy} setBusy={setBulkBusy} reload={load} />
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => runBulk("unpublish")}
                className="rounded-md border border-amber-400 bg-amber-50 px-2.5 py-1 font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-40"
              >
                批量下架
              </button>
              <div className="flex items-center gap-1.5">
                <select
                  value={bulkCat}
                  onChange={(e) => setBulkCat(e.target.value)}
                  className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink"
                >
                  <option value="">迁移分类...</option>
                  {categories.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.label}
                    </option>
                  ))}
                </select>
                {bulkCat && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => runBulk("set_category", bulkCat)}
                    className="rounded-md bg-primary px-2.5 py-1 font-medium text-white hover:bg-primary-hover disabled:opacity-40"
                  >
                    应用
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={async () => {
                  const price = prompt("输入批量设置的价格（如 ¥199，留空清除价格）：", "¥");
                  if (price === null) return;
                  setBulkBusy(true);
                  try {
                    const res = await fetch("/api/admin/projects", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ ids: selectedIds, action: "set_price", price }),
                    });
                    if (res.ok) {
                      toast("批量改价成功");
                      setSelectedIds([]);
                      load();
                    } else {
                      toast((await res.json().catch(() => ({}))).error || "批量改价失败", "error");
                    }
                  } finally {
                    setBulkBusy(false);
                  }
                }}
                className="rounded-md border border-line bg-surface px-2.5 py-1 font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-40"
              >
                批量改价
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={async () => {
                  const days = prompt(
                    "输入下载有效期（0=跟随站点默认，-1=永不过期，正整数=具体天数）：",
                    "30"
                  );
                  if (days === null) return;
                  const max = prompt(
                    "输入单文件/渠道下载上限（0=跟随站点默认，-1=不限次，正整数=具体次数）：",
                    "5"
                  );
                  if (max === null) return;
                  setBulkBusy(true);
                  try {
                    const res = await fetch("/api/admin/projects", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        ids: selectedIds,
                        action: "set_delivery_limits",
                        deliveryExpireDays: days.trim() === "" ? 0 : Number(days),
                        deliveryMaxDownloads: max.trim() === "" ? 0 : Number(max),
                      }),
                    });
                    if (res.ok) {
                      toast("批量交付限制已更新");
                      setSelectedIds([]);
                      load();
                    } else {
                      toast((await res.json().catch(() => ({}))).error || "设置失败", "error");
                    }
                  } finally {
                    setBulkBusy(false);
                  }
                }}
                className="rounded-md border border-line bg-surface px-2.5 py-1 font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-40"
              >
                批量改限次
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={async () => {
                  const publishAt = prompt(
                    "输入服务器本地时间（格式 YYYY-MM-DD HH:MM:SS，留空=立即上架）：",
                    ""
                  );
                  if (publishAt === null) return;
                  setBulkBusy(true);
                  try {
                    const res = await fetch("/api/admin/projects", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        ids: selectedIds,
                        action: "set_publish_at",
                        publishAt: publishAt.trim() || null,
                      }),
                    });
                    if (res.ok) {
                      toast("定时上架已设置");
                      setSelectedIds([]);
                      load();
                    } else {
                      toast((await res.json().catch(() => ({}))).error || "设置失败", "error");
                    }
                  } finally {
                    setBulkBusy(false);
                  }
                }}
                className="rounded-md border border-line bg-surface px-2.5 py-1 font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-40"
              >
                定时上架
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="ml-auto text-muted hover:text-ink"
          >
            取消选择
          </button>
        </div>
      )}

      <ProjectTable
        loading={loading}
        projects={filteredProjects}
        allProjects={projects}
        duplicates={duplicates}
        reload={load}
        categories={categories}
        viewMode={viewMode}
        selectedIds={selectedIds}
        allSelected={allFilteredSelected}
        togglingId={togglingId}
        onToggleAll={(checked) =>
          setSelectedIds(checked ? filteredProjects.map((p) => p.id) : [])
        }
        onToggleOne={(id, checked) =>
          setSelectedIds((prev) =>
            checked ? [...prev, id] : prev.filter((x) => x !== id)
          )
        }
        onToggleStatus={(p) => void toggleStatus(p)}
        onEdit={openEdit}
        onExport={exportOne}
        onClone={openClone}
        onChangelog={openChangelog}
        onRemove={(p) => void remove(p)}
        onRestore={(p) => void restoreProject(p)}
        onPurge={(p) => void purgeProject(p)}
      />

      {formOpen && (
        <ProjectFormModal
          editingId={editingId}
          form={form}
          setForm={setForm}
          formTab={formTab}
          setFormTab={setFormTab}
          isDirty={isDirty}
          restoredDraft={restoredDraft}
          saving={saving}
          uploading={uploading}
          mediaPct={mediaPct}
          videoUploading={videoUploading}
          galleryProgress={galleryProgress}
          error={error}
          setError={setError}
          categories={categories}
          tagOptions={tagOptions}
          projects={projects}
          onClose={() => void closeModal()}
          onDiscardDraft={discardDraft}
          onSubmit={handleSubmit}
          onBasicPaste={handleBasicPaste}
          onUploadCover={(file) => void uploadCoverFile(file)}
          onUploadGallery={(files) => void uploadGalleryFiles(files)}
          onUploadDemoVideo={(file) => void uploadDemoVideo(file)}
          onMoveGallery={moveGallery}
          onDeliveryUploadingChange={setDeliveryUploading}
        />
      )}
      <ProjectChangelogModal
        key={changelogProj?.id ?? "none"}
        project={changelogProj}
        onClose={() => setChangelogProj(null)}
        onPublished={load}
      />

      <ImportExportPanel onImported={load} />
    </div>
  );
}
