"use client";

import { useEffect, useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DetailEditor from "@/components/admin/DetailEditor";
import DeliveryEditor from "@/components/admin/DeliveryEditor";
import ImportExportPanel from "@/components/admin/ImportExportPanel";
import BilibiliPlayerModal from "@/components/BilibiliPlayerModal";
import { parseVideoSource, isVideoUrl } from "@/lib/video";
import {
  IMAGE_ACCEPT,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  VIDEO_ACCEPT,
  fmtBytes,
  isImageFile,
  isVideoFile,
  uploadMedia,
} from "@/lib/media-upload-client";
import {
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
  type DeliveryFileItem,
  type DeliveryLinkItem,
} from "@/lib/delivery";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import {
  emptyDetail,
  isEmptyDetail,
  normalizeDetail,
  type ProjectDetail,
} from "@/lib/detail";

const MAX_GALLERY_COUNT = 20;

type ProjectRow = {
  id: string;
  title: string;
  summary: string;
  cover: string | null;
  tags: string[];
  category: string;
  views: number;
  price: string | null;
  promo_price?: string | null;
  promo_ends_at?: string | null;
  sort_order?: number;
  video_id: string | null;
  status: string;
  updated_at: string;
  delivery_url: string | null;
  delivery_code: string | null;
  delivery_note: string | null;
  delivery_file: string | null;
  delivery_files?: DeliveryFileItem[];
  delivery_links?: DeliveryLinkItem[];
  delivery_expire_days: number | null;
  delivery_max_downloads: number | null;
  demo_url: string | null;
  purchase_url?: string | null;
  gallery: string[];
  detail: ProjectDetail;
  unused_codes_count?: number;
  active_grants_count?: number;
  deleted_at?: string | null;
};

type CategoryOption = { slug: string; label: string };
type TagOption = { id: number; name: string };

const EMPTY_FORM = {
  title: "",
  summary: "",
  category: "featured",
  price: "",
  promoPrice: "",
  promoEndsAt: "",
  sortOrder: 0,
  tagsText: "",
  videoId: "",
  demoUrl: "",
  purchaseUrl: "",
  status: "draft",
  cover: "",
  gallery: [] as string[],
  deliveryNote: "",
  deliveryFiles: [] as DeliveryFileItem[],
  deliveryLinks: [] as DeliveryLinkItem[],
  deliveryExpireDays: 0,
  deliveryMaxDownloads: 0,
  detail: emptyDetail(),
};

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
  const [dragZone, setDragZone] = useState<"cover" | "gallery" | null>(null);
  const [error, setError] = useState("");
  const [searchQ, setSearchQ] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [catFilter, setCatFilter] = useState("");
  const [opsFilter, setOpsFilter] = useState<"" | "no_delivery" | "no_stock">(
    initialOpsFilter === "no_delivery" || initialOpsFilter === "no_stock"
      ? initialOpsFilter
      : ""
  );
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkCat, setBulkCat] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // 更新日志弹窗
  const [changelogProj, setChangelogProj] = useState<{ id: string; title: string } | null>(null);
  const [changelogs, setChangelogs] = useState<
    Array<{ id: number; version: string; content: string; notified_count: number; created_at: string }>
  >([]);
  const [clVersion, setClVersion] = useState("");
  const [clContent, setClContent] = useState("");
  const [clNotify, setClNotify] = useState(false);
  const [clBusy, setClBusy] = useState(false);
  const [clMsg, setClMsg] = useState("");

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

  const isDirty = formOpen && JSON.stringify(form) !== initialSnapshot;

  const DRAFT_KEY = editingId ? `cn_proj_draft_${editingId}` : "cn_proj_draft_new";

  useEffect(() => {
    if (!isDirty) return;
    // 自动暂存草稿到 localStorage，防止编辑长表单时会话过期或误关页面丢稿
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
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

  async function openChangelog(p: ProjectRow) {
    setChangelogProj({ id: p.id, title: p.title });
    setClVersion("");
    setClContent("");
    setClNotify(false);
    setClMsg("");
    const res = await fetch(`/api/admin/projects/${p.id}/changelogs`);
    const d = await res.json().catch(() => ({}));
    setChangelogs(d.changelogs || []);
  }

  async function publishChangelog(e: React.FormEvent) {
    e.preventDefault();
    if (!changelogProj || !clVersion.trim() || !clContent.trim()) return;
    setClBusy(true);
    setClMsg("");
    try {
      const res = await fetch(`/api/admin/projects/${changelogProj.id}/changelogs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: clVersion.trim(),
          content: clContent.trim(),
          notifyBuyers: clNotify,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setClVersion("");
        setClContent("");
        setClMsg(
          clNotify
            ? `已发布更新日志，并通知了 ${d.notified ?? 0} 位已购用户`
            : "已发布更新日志"
        );
        const listRes = await fetch(`/api/admin/projects/${changelogProj.id}/changelogs`);
        const listData = await listRes.json().catch(() => ({}));
        setChangelogs(listData.changelogs || []);
        load();
      } else {
        setClMsg(d.error || "发布失败");
      }
    } finally {
      setClBusy(false);
    }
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
        : `确定恢复已选中的 ${selectedIds.length} 个项目？\n\n恢复后将处于草稿状态，确认无误后可重新上架。`,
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
          : `已恢复 ${d.affected ?? selectedIds.length} 个项目（当前为草稿状态）`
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

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadCoverFile(file);
    e.target.value = "";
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

  async function handleGalleryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    await uploadGalleryFiles(files);
    e.target.value = "";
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
      toast(nextStatus === "published" ? `已上架「${p.title}」` : `已下架「${p.title}」`);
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
    toast(`已恢复项目「${p.title}」（当前为草稿状态，确认后可重新上架）`);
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

  const inputCls =
    "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  const filteredProjects = projects.filter((p) => {
    if (statusFilter && p.status !== statusFilter) return false;
    if (catFilter && p.category !== catFilter) return false;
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
        (p.tags || []).some((t) => t.toLowerCase().includes(kw));
      if (!hit) return false;
    }
    return true;
  });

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
        <select
          value={opsFilter}
          onChange={(e) =>
            setOpsFilter(e.target.value as "" | "no_delivery" | "no_stock")
          }
          aria-label="按运营检查筛选"
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink-soft focus:border-primary focus:outline-none"
        >
          <option value="">全部交付/库存</option>
          <option value="no_delivery">⚠️ 未配置交付</option>
          <option value="no_stock">🎟️ 无可用兑换码</option>
        </select>
        {(searchQ || statusFilter || catFilter || opsFilter) && (
          <button
            type="button"
            onClick={() => {
              setSearchQ("");
              setStatusFilter("");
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
                    "输入定时上架时间（格式 YYYY-MM-DD HH:MM:SS，留空=立即上架）：",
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

      <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[940px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="w-10 px-3 py-3">
                <input
                  type="checkbox"
                  aria-label="全选当前列表项目"
                  checked={allFilteredSelected}
                  onChange={(e) =>
                    setSelectedIds(
                      e.target.checked ? filteredProjects.map((p) => p.id) : []
                    )
                  }
                />
              </th>
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">分类</th>
              <th className="px-4 py-3 font-medium">价格</th>
              <th className="px-4 py-3 font-medium">交付</th>
              <th className="px-4 py-3 font-medium">库存 / 浏览</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">更新时间</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : filteredProjects.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-muted">
                  暂无匹配项目
                </td>
              </tr>
            ) : (
              filteredProjects.map((p) => (
                <tr key={p.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label={`选择 ${p.title}`}
                      checked={selectedIds.includes(p.id)}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked
                            ? [...prev, p.id]
                            : prev.filter((id) => id !== p.id)
                        )
                      }
                    />
                  </td>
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
                  <td className="px-4 py-3 text-ink-soft">
                    {p.promo_price ? (
                      <div className="flex flex-col">
                        <span className="font-semibold text-red-600">
                          {p.promo_price}
                          <span className="ml-1 rounded bg-red-50 px-1 py-0.5 text-[10px] font-medium text-red-600">
                            特价
                          </span>
                        </span>
                        {p.price && (
                          <span className="text-[11px] text-muted line-through">
                            {p.price}
                          </span>
                        )}
                      </div>
                    ) : (
                      p.price || "—"
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {(() => {
                      const fCount = normalizeDeliveryFiles(
                        p.delivery_files,
                        p.delivery_file
                      ).length;
                      const lCount = normalizeDeliveryLinks(
                        p.delivery_links,
                        p.delivery_url,
                        p.delivery_code
                      ).length;
                      if (fCount > 0 && lCount > 0) {
                        return (
                          <span className="rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                            站内({fCount}) + 外链({lCount})
                          </span>
                        );
                      }
                      if (fCount > 0) {
                        return (
                          <span className="rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                            站内托管{fCount > 1 ? `(${fCount})` : ""}
                          </span>
                        );
                      }
                      if (lCount > 0 || p.delivery_note || p.delivery_code) {
                        return (
                          <span className="rounded-md bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                            外链{lCount > 1 ? `(${lCount})` : ""}
                          </span>
                        );
                      }
                      return (
                        <span className="rounded-md bg-line px-2 py-0.5 text-xs font-medium text-muted">
                          未配置
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    <div>
                      码库存{" "}
                      <span
                        className={
                          (p.unused_codes_count ?? 0) === 0
                            ? "font-semibold text-amber-600"
                            : "font-medium text-ink"
                        }
                      >
                        {p.unused_codes_count ?? 0}
                      </span>
                    </div>
                    <div className="text-muted">
                      {p.views.toLocaleString()} 浏览
                    </div>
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
                  <td className="px-4 py-3 text-ink-soft">
                    {viewMode === "trash" && p.deleted_at ? (
                      <div className="text-xs">
                        <div className="text-red-600">删于 {p.deleted_at}</div>
                        <div className="text-muted">更于 {p.updated_at}</div>
                      </div>
                    ) : (
                      p.updated_at
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {viewMode === "trash" ? (
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => restoreProject(p)}
                          className="text-sm font-medium text-success hover:underline"
                        >
                          恢复项目
                        </button>
                        <button
                          type="button"
                          onClick={() => purgeProject(p)}
                          className="text-sm text-red-600 hover:underline"
                        >
                          彻底删除
                        </button>
                      </div>
                    ) : (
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
                          onClick={() => exportOne(p, "json")}
                          title="导出此项目为 JSON"
                          className="text-sm text-ink-soft hover:text-primary hover:underline"
                        >
                          导出
                        </button>
                        <button
                          onClick={() => exportOne(p, "zip")}
                          title="导出此项目为 ZIP（含相册图片与视频）"
                          className="text-sm text-ink-soft hover:text-primary hover:underline"
                        >
                          导出ZIP
                        </button>
                        <button
                          onClick={() => openClone(p)}
                          className="text-sm text-ink-soft hover:text-primary hover:underline"
                        >
                          复制
                        </button>
                        <button
                          onClick={() => openChangelog(p)}
                          className="text-sm text-ink-soft hover:text-primary hover:underline"
                        >
                          日志
                        </button>
                        <button
                          onClick={() => remove(p)}
                          className="text-sm text-red-500 hover:underline"
                        >
                          移入回收站
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onKeyDown={(e) => {
            if (e.key === "Escape") void closeModal();
          }}
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-surface shadow-xl">
            {/* 固定顶部：标题 + 分组 Tab + 关闭 */}
            <div className="shrink-0 border-b border-line px-6 pt-5 pb-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-lg font-semibold text-ink">
                    {editingId ? "编辑项目" : "新增项目"}
                  </h2>
                  {isDirty && (
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                      未保存
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void closeModal()}
                  aria-label="关闭弹窗"
                  className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg hover:text-ink"
                >
                  ✕
                </button>
              </div>

              {restoredDraft && !editingId && (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                  <span>已恢复上次未保存草稿</span>
                  <button
                    type="button"
                    onClick={discardDraft}
                    className="font-medium text-amber-900 underline hover:opacity-80"
                  >
                    清空草稿
                  </button>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                {(
                  [
                    { id: "basic", label: "基本信息" },
                    {
                      id: "detail",
                      label: "详情内容",
                      badge: !isEmptyDetail(normalizeDetail(form.detail))
                        ? "已填"
                        : undefined,
                    },
                    {
                      id: "delivery",
                      label: "交付配置",
                      badge:
                        form.deliveryFiles.length > 0 ||
                        form.deliveryLinks.length > 0 ||
                        form.deliveryNote
                          ? "已配"
                          : "未配",
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFormTab(t.id)}
                    className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                      formTab === t.id
                        ? "bg-primary text-white"
                        : "bg-bg text-ink-soft hover:text-ink"
                    }`}
                  >
                    <span>{t.label}</span>
                    {"badge" in t && t.badge && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          formTab === t.id
                            ? "bg-white/20 text-white"
                            : t.badge === "未配"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-success/15 text-success"
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                {/* Tab 1: 基本信息 */}
                <div
                  className={formTab === "basic" ? "space-y-4" : "hidden"}
                  onPaste={handleBasicPaste}
                >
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
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragZone("cover");
                }}
                onDragLeave={() => setDragZone((z) => (z === "cover" ? null : z))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragZone(null);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void uploadCoverFile(f);
                }}
                className={`rounded-xl border p-3 transition-colors ${
                  dragZone === "cover"
                    ? "border-primary bg-primary-soft/30"
                    : "border-transparent bg-transparent p-0"
                }`}
              >
                <span className="mb-1 block text-sm font-medium text-ink">
                  封面图{" "}
                  <span className="font-normal text-muted">
                    （支持拖拽上传或 Ctrl+V 直接粘贴截图，≤ 5MB）
                  </span>
                </span>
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
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragZone("gallery");
                }}
                onDragLeave={() => setDragZone((z) => (z === "gallery" ? null : z))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragZone(null);
                  const files = Array.from(e.dataTransfer.files ?? []);
                  if (files.length > 0) void uploadGalleryFiles(files);
                }}
                className={`rounded-xl border border-dashed p-3 transition-colors ${
                  dragZone === "gallery"
                    ? "border-primary bg-primary-soft/30"
                    : "border-line bg-bg/50"
                }`}
              >
                <span className="mb-1.5 block text-sm font-medium text-ink">
                  项目相册{" "}
                  <span className="font-normal text-muted">
                    （{form.gallery.length}/{MAX_GALLERY_COUNT} 项，图片或视频均可，支持多选、拖拽或 Ctrl+V 粘贴；图片 ≤100MB，视频 ≤10GB，大文件自动分片）
                  </span>
                </span>
                {form.gallery.length > 0 && (
                  <div className="mb-2.5 flex flex-wrap gap-2.5">
                    {form.gallery.map((src, i) => (
                      <div
                        key={`${src}-${i}`}
                        className="relative flex flex-col items-center rounded-lg border border-line bg-surface p-1"
                      >
                        {isVideoUrl(src) ? (
                          <div className="relative h-16 w-24 overflow-hidden rounded bg-black">
                            <video
                              src={src}
                              preload="metadata"
                              muted
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute inset-0 flex items-center justify-center text-lg text-white drop-shadow">
                              ▶
                            </span>
                          </div>
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={src}
                            alt=""
                            className="h-16 w-24 rounded object-cover"
                          />
                        )}
                        <div className="mt-1 flex w-full items-center justify-between gap-1 px-0.5 text-[11px] text-muted">
                          <button
                            type="button"
                            disabled={i === 0}
                            onClick={() => moveGallery(i, i - 1)}
                            title="前移"
                            aria-label={`前移第 ${i + 1} 张相册图`}
                            className="rounded px-1 hover:bg-bg hover:text-primary disabled:opacity-30"
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            hidden={isVideoUrl(src)}
                            onClick={() => setForm((f) => ({ ...f, cover: src }))}
                            title="设为封面图"
                            className={`rounded px-1 transition-colors ${
                              form.cover === src
                                ? "font-medium text-primary"
                                : "hover:bg-bg hover:text-primary"
                            }`}
                          >
                            {form.cover === src ? "★ 封面" : "设封面"}
                          </button>
                          <button
                            type="button"
                            disabled={i === form.gallery.length - 1}
                            onClick={() => moveGallery(i, i + 1)}
                            title="后移"
                            aria-label={`后移第 ${i + 1} 张相册图`}
                            className="rounded px-1 hover:bg-bg hover:text-primary disabled:opacity-30"
                          >
                            →
                          </button>
                        </div>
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
                  accept={`${IMAGE_ACCEPT},${VIDEO_ACCEPT}`}
                  onChange={handleGalleryUpload}
                  disabled={uploading}
                  aria-label="上传项目相册图片或视频"
                  className="block w-full text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
                />
                {galleryProgress && (
                  <p className="mt-1.5 text-xs text-primary">
                    正在上传第 {Math.min(galleryProgress.done + 1, galleryProgress.total)} / {galleryProgress.total} 个
                    {mediaPct !== null ? `（${mediaPct}%）` : ""}…
                  </p>
                )}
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
                    常规售价 <span className="font-normal text-muted">（特价时显示为划线原价）</span>
                  </label>
                  <input
                    id="pm-price"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="如 ¥199"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="pm-promo-price" className="mb-1 block text-sm font-medium text-ink">
                    限时活动价 <span className="font-normal text-muted">（选填，留空不打折）</span>
                  </label>
                  <input
                    id="pm-promo-price"
                    value={form.promoPrice}
                    onChange={(e) => setForm({ ...form, promoPrice: e.target.value })}
                    placeholder="如 ¥99"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="pm-promo-ends" className="mb-1 block text-sm font-medium text-ink">
                    特价截止时间 <span className="font-normal text-muted">（选填，到期自动恢复原价）</span>
                  </label>
                  <input
                    id="pm-promo-ends"
                    type="datetime-local"
                    value={form.promoEndsAt}
                    onChange={(e) => setForm({ ...form, promoEndsAt: e.target.value })}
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

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="pm-video" className="mb-1 block text-sm font-medium text-ink">
                    演示视频（本地上传 / B 站链接 / BV 号 / 直链 MP4）
                  </label>
                  <input
                    id="pm-video"
                    value={form.videoId}
                    onChange={(e) => setForm({ ...form, videoId: e.target.value })}
                    placeholder="BVxxxx / B站链接 / https://.../demo.mp4"
                    className={inputCls}
                  />
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <input
                      type="file"
                      accept={VIDEO_ACCEPT}
                      disabled={uploading}
                      aria-label="上传本地演示视频"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadDemoVideo(f);
                        e.target.value = "";
                      }}
                      className="block text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
                    />
                    {videoUploading && (
                      <span className="text-xs text-primary">
                        上传中 {mediaPct ?? 0}%（最大 10GB，分片上传）
                      </span>
                    )}
                  </div>
                  {form.videoId.trim() && (() => {
                    const parsedVideo = parseVideoSource(form.videoId);
                    if (!parsedVideo) {
                      return (
                        <p className="mt-1 text-xs text-amber-700">
                          无法识别该地址，请填 B 站 BV 号/链接或 http(s):// 直链 MP4
                        </p>
                      );
                    }
                    return (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-success">
                          {parsedVideo.kind === "bilibili"
                            ? `✓ 已识别 B 站视频：${parsedVideo.id}`
                            : form.videoId.startsWith("/covers/")
                              ? "✓ 已上传本地视频"
                              : "✓ 已识别直链 MP4 视频"}
                        </span>
                        <BilibiliPlayerModal
                          videoId={form.videoId}
                          title={form.title || "视频预览"}
                          buttonLabel="▶ 预览视频"
                          buttonClassName="rounded border border-primary/40 px-2 py-0.5 text-xs font-medium text-primary hover:bg-primary-soft"
                        />
                      </div>
                    );
                  })()}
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

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                    填写后项目页显示「查看在线演示」按钮（http/https）。
                  </p>
                </div>
                <div>
                  <label htmlFor="pm-purchase" className="mb-1 block text-sm font-medium text-ink">
                    购买 / 发卡直达链接（选填）
                  </label>
                  <input
                    id="pm-purchase"
                    value={form.purchaseUrl}
                    onChange={(e) => setForm({ ...form, purchaseUrl: e.target.value })}
                    placeholder="https://mbd.pub/... 或发卡商品页"
                    className={inputCls}
                  />
                  <p className="mt-1 text-xs text-muted">
                    留空则使用站点默认购买地址或微信扫码购买引导。
                  </p>
                </div>
              </div>
                </div>

                {/* Tab 3: 交付配置 */}
                <div className={formTab === "delivery" ? "space-y-4" : "hidden"}>
                  <DeliveryEditor
                    projectId={editingId}
                    files={form.deliveryFiles}
                    links={form.deliveryLinks}
                    note={form.deliveryNote}
                    expireDays={form.deliveryExpireDays}
                    maxDownloads={form.deliveryMaxDownloads}
                    onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
                    onUploadingChange={setDeliveryUploading}
                    onError={setError}
                  />
                </div>

                {/* Tab 2: 详情内容模块 */}
                <div className={formTab === "detail" ? "space-y-4" : "hidden"}>
                  <DetailEditor
                    value={form.detail}
                    onChange={(detail) => setForm({ ...form, detail })}
                    projectTitle={form.title}
                    projectSummary={form.summary}
                    existingProjects={projects
                      .filter((p) => p.id !== editingId)
                      .map((p) => ({
                        id: p.id,
                        title: p.title,
                        detail: p.detail,
                      }))}
                  />
                </div>
              </div>

              {/* 固定吸底操作栏 */}
              <div className="shrink-0 border-t border-line bg-surface px-6 py-3.5">
                {error && (
                  <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
                    {error}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-muted">
                    {!form.title.trim()
                      ? "请先在「基本信息」填写项目标题"
                      : form.status === "published"
                        ? "当前状态：已发布（保存后前台可见）"
                        : "当前状态：草稿（保存后仅管理员可预览）"}
                  </span>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => void closeModal()}
                      className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft transition-colors hover:bg-bg"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      disabled={saving || !form.title.trim()}
                      className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
                    >
                      {saving ? "保存中..." : "保存"}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* 更新日志弹窗 */}
      {changelogProj && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setChangelogProj(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-ink">
                📝 更新日志 · {changelogProj.title}
              </h3>
              <button
                type="button"
                onClick={() => setChangelogProj(null)}
                className="rounded-lg p-1 text-muted hover:bg-bg hover:text-ink"
              >
                ✕
              </button>
            </div>
            <form onSubmit={publishChangelog} className="mt-4 space-y-3">
              <input
                required
                value={clVersion}
                onChange={(e) => setClVersion(e.target.value)}
                placeholder="版本号，如 v1.2.0"
                className={inputCls}
              />
              <textarea
                required
                rows={3}
                value={clContent}
                onChange={(e) => setClContent(e.target.value)}
                placeholder="本次更新内容（如升级 Spring Boot 3.4、修复 SQL 导入兼容性问题）"
                className={inputCls}
              />
              <label className="flex items-center gap-2 text-xs text-ink-soft">
                <input
                  type="checkbox"
                  checked={clNotify}
                  onChange={(e) => setClNotify(e.target.checked)}
                />
                发布后自动发送邮件通知该项目的所有已购用户
              </label>
              <div className="flex items-center justify-between gap-2">
                {clMsg ? (
                  <span className="text-xs text-success">{clMsg}</span>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={clBusy}
                  className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  {clBusy ? "发布中..." : "发布更新日志"}
                </button>
              </div>
            </form>
            {changelogs.length > 0 && (
              <div className="mt-4 max-h-52 space-y-2 overflow-y-auto border-t border-line pt-3 text-xs">
                {changelogs.map((c) => (
                  <div key={c.id} className="rounded-lg bg-bg p-2.5">
                    <div className="flex items-center justify-between text-muted">
                      <span className="font-mono font-semibold text-primary">
                        {c.version}
                      </span>
                      <span>
                        {c.created_at.slice(0, 16)}
                        {c.notified_count > 0 ? ` · 已通知 ${c.notified_count} 人` : ""}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-ink-soft">
                      {c.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ImportExportPanel onImported={load} />
    </div>
  );
}
