"use client";

import { useState } from "react";
import { isVideoUrl } from "@/lib/video";
import { IMAGE_ACCEPT, VIDEO_ACCEPT } from "@/lib/media-upload-client";
import { INPUT_CLS, MAX_GALLERY_COUNT } from "./types";

export default function ProjectMediaFields({
  cover,
  gallery,
  uploading,
  mediaPct,
  galleryProgress,
  onCoverChange,
  onUploadCover,
  onUploadGallery,
  onMoveGallery,
  onRemoveGallery,
}: {
  cover: string;
  gallery: string[];
  uploading: boolean;
  mediaPct: number | null;
  galleryProgress: { done: number; total: number } | null;
  onCoverChange: (url: string) => void;
  onUploadCover: (file: File) => void;
  onUploadGallery: (files: File[]) => void;
  onMoveGallery: (from: number, to: number) => void;
  onRemoveGallery: (index: number) => void;
}) {
  const [dragZone, setDragZone] = useState<"cover" | "gallery" | null>(null);

  return (
    <>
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
          if (f) onUploadCover(f);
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
            （支持拖拽上传或 Ctrl+V 直接粘贴截图，≤ 100MB）
          </span>
        </span>
        <div className="flex items-center gap-3">
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cover}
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
              accept={IMAGE_ACCEPT}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadCover(file);
                e.target.value = "";
              }}
              disabled={uploading}
              aria-label="上传封面图"
              className="block w-full text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
            />
            <input
              value={cover}
              onChange={(e) => onCoverChange(e.target.value)}
              placeholder="或直接填写图片路径 /covers/xxx.png"
              aria-label="封面图路径"
              className={INPUT_CLS}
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
          if (files.length > 0) onUploadGallery(files);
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
            （{gallery.length}/{MAX_GALLERY_COUNT} 项，图片或视频均可，支持多选、拖拽或 Ctrl+V 粘贴；图片 ≤100MB，视频 ≤10GB，大文件自动分片）
          </span>
        </span>
        {gallery.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-2.5">
            {gallery.map((src, i) => (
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
                    onClick={() => onMoveGallery(i, i - 1)}
                    title="前移"
                    aria-label={`前移第 ${i + 1} 张相册图`}
                    className="rounded px-1 hover:bg-bg hover:text-primary disabled:opacity-30"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    hidden={isVideoUrl(src)}
                    onClick={() => onCoverChange(src)}
                    title="设为封面图"
                    className={`rounded px-1 transition-colors ${
                      cover === src
                        ? "font-medium text-primary"
                        : "hover:bg-bg hover:text-primary"
                    }`}
                  >
                    {cover === src ? "★ 封面" : "设封面"}
                  </button>
                  <button
                    type="button"
                    disabled={i === gallery.length - 1}
                    onClick={() => onMoveGallery(i, i + 1)}
                    title="后移"
                    aria-label={`后移第 ${i + 1} 张相册图`}
                    className="rounded px-1 hover:bg-bg hover:text-primary disabled:opacity-30"
                  >
                    →
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveGallery(i)}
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
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length > 0) onUploadGallery(files);
            e.target.value = "";
          }}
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
    </>
  );
}
