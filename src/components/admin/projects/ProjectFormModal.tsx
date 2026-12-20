"use client";

import type { Dispatch, SetStateAction } from "react";
import DetailEditor from "@/components/admin/DetailEditor";
import DeliveryEditor from "@/components/admin/DeliveryEditor";
import BilibiliPlayerModal from "@/components/BilibiliPlayerModal";
import { parseVideoSource } from "@/lib/video";
import { VIDEO_ACCEPT } from "@/lib/media-upload-client";
import { isEmptyDetail, normalizeDetail } from "@/lib/detail";
import { CodeWarning } from "./ProjectListEditors";
import ProjectMediaFields from "./ProjectMediaFields";
import {
  INPUT_CLS,
  type CategoryOption,
  type ProjectFormState,
  type ProjectRow,
  type TagOption,
} from "./types";

export default function ProjectFormModal({
  editingId,
  form,
  setForm,
  formTab,
  setFormTab,
  isDirty,
  restoredDraft,
  saving,
  uploading,
  mediaPct,
  videoUploading,
  galleryProgress,
  error,
  setError,
  categories,
  tagOptions,
  projects,
  onClose,
  onDiscardDraft,
  onSubmit,
  onBasicPaste,
  onUploadCover,
  onUploadGallery,
  onUploadDemoVideo,
  onMoveGallery,
  onDeliveryUploadingChange,
}: {
  editingId: string | null;
  form: ProjectFormState;
  setForm: Dispatch<SetStateAction<ProjectFormState>>;
  formTab: "basic" | "detail" | "delivery";
  setFormTab: (tab: "basic" | "detail" | "delivery") => void;
  isDirty: boolean;
  restoredDraft: boolean;
  saving: boolean;
  uploading: boolean;
  mediaPct: number | null;
  videoUploading: boolean;
  galleryProgress: { done: number; total: number } | null;
  error: string;
  setError: (msg: string) => void;
  categories: CategoryOption[];
  tagOptions: TagOption[];
  projects: ProjectRow[];
  onClose: () => void;
  onDiscardDraft: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onBasicPaste: (e: React.ClipboardEvent) => void;
  onUploadCover: (file: File) => void;
  onUploadGallery: (files: File[]) => void;
  onUploadDemoVideo: (file: File) => void;
  onMoveGallery: (from: number, to: number) => void;
  onDeliveryUploadingChange: (busy: boolean) => void;
}) {
  const current = projects.find((p) => p.id === editingId);
  const scheduled = current?.listing_state === "scheduled";
  const hiddenLabel = current?.last_unlisted_at || current?.listing_state === "published" ? "下架" : "草稿";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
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
              onClick={onClose}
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
                onClick={onDiscardDraft}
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

        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {/* Tab 1: 基本信息 */}
            <div
              className={formTab === "basic" ? "space-y-4" : "hidden"}
              onPaste={onBasicPaste}
            >
              <div>
                <label htmlFor="pm-title" className="mb-1 block text-sm font-medium text-ink">
                  标题 *
                </label>
                <input
                  id="pm-title"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>

              <fieldset className="rounded-xl border border-line p-3">
                <legend className="px-1 text-sm font-medium text-ink">内部信息 · 仅后台可见</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-sm text-ink">
                    内部编码
                    <input
                      value={form.internalCode}
                      maxLength={64}
                      onChange={(e) => setForm({ ...form, internalCode: e.target.value })}
                      placeholder="如 JAVA-023"
                      className={INPUT_CLS + " mt-1"}
                    />
                  </label>
                  <label className="text-sm text-ink sm:col-span-2">
                    内部备注
                    <textarea
                      value={form.adminNote}
                      maxLength={2000}
                      rows={2}
                      onChange={(e) => setForm({ ...form, adminNote: e.target.value })}
                      placeholder="如源码目录、版本差异、维护记录"
                      className={INPUT_CLS + " mt-1"}
                    />
                  </label>
                </div>
                <CodeWarning projects={projects} id={editingId} code={form.internalCode} />
                <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                  <label>源码来源
                    <input value={form.sourceName} maxLength={200} placeholder="如自研、供应商或平台"
                      className={INPUT_CLS + " mt-1"} onChange={(e) => setForm({ ...form, sourceName: e.target.value })} />
                  </label>
                  <label>成本价（元）
                    <input value={form.cost} inputMode="decimal" placeholder="未填写" maxLength={13}
                      className={INPUT_CLS + " mt-1"} onChange={(e) => setForm({ ...form, cost: e.target.value })} />
                  </label>
                  <label>原始目录
                    <input value={form.sourceDir} maxLength={1000} placeholder="本地或服务器路径"
                      className={INPUT_CLS + " mt-1"} onChange={(e) => setForm({ ...form, sourceDir: e.target.value })} />
                  </label>
                  <label>仓库地址
                    <input value={form.repoUrl} maxLength={1000} placeholder="HTTPS 或 SSH 地址，请勿包含密钥"
                      className={INPUT_CLS + " mt-1"} onChange={(e) => setForm({ ...form, repoUrl: e.target.value })} />
                  </label>
                </div>
                <p className="mt-2 text-xs text-muted">内部信息不随项目复制或导出，也不暂存到浏览器草稿。</p>
              </fieldset>

              <div>
                <label htmlFor="pm-summary" className="mb-1 block text-sm font-medium text-ink">
                  简介
                </label>
                <textarea
                  id="pm-summary"
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                  rows={3}
                  className={INPUT_CLS}
                />
              </div>

              <ProjectMediaFields
                cover={form.cover}
                gallery={form.gallery}
                uploading={uploading}
                mediaPct={mediaPct}
                galleryProgress={galleryProgress}
                onCoverChange={(url) => setForm((f) => ({ ...f, cover: url }))}
                onUploadCover={onUploadCover}
                onUploadGallery={onUploadGallery}
                onMoveGallery={onMoveGallery}
                onRemoveGallery={(idx) =>
                  setForm((f) => ({
                    ...f,
                    gallery: f.gallery.filter((_, i) => i !== idx),
                  }))
                }
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="pm-category" className="mb-1 block text-sm font-medium text-ink">
                    分类
                  </label>
                  <select
                    id="pm-category"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className={INPUT_CLS}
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
                    className={INPUT_CLS}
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
                    className={INPUT_CLS}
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
                    className={INPUT_CLS}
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
                    className={INPUT_CLS}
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
                  className={INPUT_CLS}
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
                    className={INPUT_CLS}
                  />
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <input
                      type="file"
                      accept={VIDEO_ACCEPT}
                      disabled={uploading}
                      aria-label="上传本地演示视频"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onUploadDemoVideo(f);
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
                    className={INPUT_CLS}
                  >
                    <option value="published">{scheduled ? "保留定时上架" : "上架"}</option>
                    <option value="draft">{hiddenLabel}</option>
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
                    className={INPUT_CLS}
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
                    className={INPUT_CLS}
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
                onUploadingChange={onDeliveryUploadingChange}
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
                    ? scheduled ? `计划上架 ${current.publish_at}` : "保存后上架"
                    : `保存为${hiddenLabel}，前台不可见`}
              </span>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={onClose}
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
  );
}
