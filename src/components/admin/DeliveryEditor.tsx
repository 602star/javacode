"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  defaultFileLabel,
  formatFileSize,
  type DeliveryFileItem,
  type DeliveryLinkItem,
} from "@/lib/delivery";

const MAX_DELIVERY_BYTES = 500 * 1024 * 1024;
const CHUNK_THRESHOLD_BYTES = 10 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 5 * 1024 * 1024;

const inputCls =
  "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

const smallBtn =
  "shrink-0 rounded-md border border-line px-2 py-1.5 text-xs text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-35";

const dangerBtn =
  "shrink-0 rounded-md border border-line px-2 py-1.5 text-xs text-ink-soft transition-colors hover:border-red-300 hover:text-red-500";

const LINK_PRESETS = ["百度网盘", "夸克网盘", "阿里云盘", "123云盘", "自定义外链"] as const;

type LibraryFile = {
  path: string;
  label: string;
  size: number;
  mtime: string;
  shared: boolean;
  refCount: number;
  refProjects: string[];
};

function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function DeliveryEditor({
  projectId,
  files,
  links,
  note,
  expireDays,
  maxDownloads,
  onChange,
  onUploadingChange,
  onError,
}: {
  projectId: string | null;
  files: DeliveryFileItem[];
  links: DeliveryLinkItem[];
  note: string;
  expireDays: number;
  maxDownloads: number;
  onChange: (patch: {
    deliveryFiles?: DeliveryFileItem[];
    deliveryLinks?: DeliveryLinkItem[];
    deliveryNote?: string;
    deliveryExpireDays?: number;
    deliveryMaxDownloads?: number;
  }) => void;
  onUploadingChange?: (uploading: boolean) => void;
  onError: (msg: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{
    percent: number;
    loaded: number;
    total: number;
  } | null>(null);
  const [saveAsShared, setSaveAsShared] = useState(false);
  const [dragging, setDragging] = useState(false);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const abortChunkRef = useRef<AbortController | null>(null);
  const activeUploadIdRef = useRef<string | null>(null);
  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  const abortActiveUpload = useCallback(() => {
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    if (abortChunkRef.current) {
      abortChunkRef.current.abort();
      abortChunkRef.current = null;
    }
    const uid = activeUploadIdRef.current;
    if (uid) {
      activeUploadIdRef.current = null;
      void fetch(
        `/api/admin/delivery-upload/chunk?uploadId=${encodeURIComponent(uid)}`,
        { method: "DELETE", keepalive: true }
      ).catch(() => {});
    }
  }, []);

  useEffect(() => () => {
    abortActiveUpload();
  }, [abortActiveUpload]);

  // 已有资源库复选面板
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryFiles, setLibraryFiles] = useState<LibraryFile[]>([]);
  const [libraryQuery, setLibraryQuery] = useState("");

  async function openLibrary() {
    const next = !libraryOpen;
    setLibraryOpen(next);
    if (!next) return;
    setLibraryLoading(true);
    try {
      const res = await fetch("/api/admin/delivery-files");
      const data = await res.json();
      if (res.ok) setLibraryFiles(data.files || []);
      else onError(data.error || "加载已有资源失败");
    } catch {
      onError("加载已有资源失败，请重试");
    } finally {
      setLibraryLoading(false);
    }
  }

  function toggleLibraryFile(lf: LibraryFile) {
    const exists = files.some((f) => f.path === lf.path);
    if (exists) {
      onChange({ deliveryFiles: files.filter((f) => f.path !== lf.path) });
    } else {
      if (files.length >= 20) {
        onError("单个项目最多绑定 20 个站内托管文件");
        return;
      }
      onChange({
        deliveryFiles: [
          ...files,
          { label: lf.label, path: lf.path, size: lf.size },
        ],
      });
    }
  }

  async function uploadFileChunked(file: File) {
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE_BYTES);
    const uploadId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const ac = new AbortController();
    abortChunkRef.current = ac;
    activeUploadIdRef.current = uploadId;

    setUploading(true);
    onUploadingChange?.(true);
    setProgress({ percent: 0, loaded: 0, total: file.size });
    onError("");

    try {
      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE_BYTES;
        const end = Math.min(start + CHUNK_SIZE_BYTES, file.size);
        const fd = new FormData();
        fd.append("uploadId", uploadId);
        fd.append("chunkIndex", String(i));
        fd.append("totalChunks", String(totalChunks));
        fd.append("fileName", file.name);
        fd.append("projectId", projectId ?? "");
        if (saveAsShared) fd.append("shared", "1");
        fd.append("chunk", file.slice(start, end), file.name);

        const res = await fetch("/api/admin/delivery-upload/chunk", {
          method: "POST",
          body: fd,
          signal: ac.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          onError(data.error || `分片上传失败（HTTP ${res.status}）`);
          return;
        }
        setProgress({
          percent: Math.min(100, Math.round((end / file.size) * 100)),
          loaded: end,
          total: file.size,
        });
        if (data.completed && data.path) {
          const item: DeliveryFileItem = {
            label: data.name || defaultFileLabel(data.path),
            path: data.path,
            size: typeof data.size === "number" ? data.size : file.size,
          };
          onChange({ deliveryFiles: [...filesRef.current, item] });
        }
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        onError("网络错误，分片上传中断");
      }
    } finally {
      abortChunkRef.current = null;
      activeUploadIdRef.current = null;
      setUploading(false);
      onUploadingChange?.(false);
      setProgress(null);
    }
  }

  function uploadFile(file: File) {
    if (file.size === 0) {
      onError("交付文件内容为空");
      return;
    }
    if (file.size > MAX_DELIVERY_BYTES) {
      onError("交付文件不能超过 500MB");
      return;
    }
    if (files.length >= 20) {
      onError("单个项目最多绑定 20 个站内托管文件");
      return;
    }

    if (file.size > CHUNK_THRESHOLD_BYTES) {
      void uploadFileChunked(file);
      return;
    }

    if (xhrRef.current) xhrRef.current.abort();

    setUploading(true);
    onUploadingChange?.(true);
    setProgress({ percent: 0, loaded: 0, total: file.size });
    onError("");

    const fd = new FormData();
    fd.append("file", file);
    fd.append("projectId", projectId ?? "");
    if (saveAsShared) fd.append("shared", "1");

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        setProgress({
          percent: Math.min(100, Math.round((ev.loaded / ev.total) * 100)),
          loaded: ev.loaded,
          total: ev.total,
        });
      }
    };

    xhr.onload = () => {
      xhrRef.current = null;
      setUploading(false);
      onUploadingChange?.(false);
      setProgress(null);
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && data.path) {
          const item: DeliveryFileItem = {
            label: data.name || defaultFileLabel(data.path),
            path: data.path,
            size: typeof data.size === "number" ? data.size : file.size,
          };
          onChange({ deliveryFiles: [...filesRef.current, item] });
        } else {
          onError(data.error || `上传失败（HTTP ${xhr.status}）`);
        }
      } catch {
        onError("上传失败，服务端响应异常");
      }
    };

    xhr.onerror = () => {
      xhrRef.current = null;
      setUploading(false);
      onUploadingChange?.(false);
      setProgress(null);
      onError("网络错误，交付文件上传失败");
    };

    xhr.onabort = () => {
      xhrRef.current = null;
      setUploading(false);
      onUploadingChange?.(false);
      setProgress(null);
    };

    xhr.open("POST", "/api/admin/delivery-upload");
    xhr.send(fd);
  }

  function cancelUpload() {
    abortActiveUpload();
  }

  function addLinkPreset(preset: string) {
    if (links.length >= 20) {
      onError("单个项目最多配置 20 条外链渠道");
      return;
    }
    onChange({
      deliveryLinks: [
        ...links,
        {
          label: preset === "自定义外链" ? "" : preset,
          url: "",
          code: "",
          note: "",
        },
      ],
    });
  }

  const filteredLibrary = libraryFiles.filter((lf) => {
    const q = libraryQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      lf.label.toLowerCase().includes(q) ||
      lf.path.toLowerCase().includes(q) ||
      lf.refProjects.some((t) => t.toLowerCase().includes(q))
    );
  });

  const selectedPaths = new Set(files.map((f) => f.path));

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-bg p-4">
        <h3 className="text-sm font-semibold text-ink">📦 多渠道交付内容</h3>
        <p className="mt-1 text-xs text-muted">
          支持<strong>多个站内托管文件</strong>（含通用共享资源复选）与
          <strong>多个网盘外链渠道</strong>同时交付，兑换后所有渠道统一走凭证鉴权与限次防护。
        </p>

        {/* 一、站内托管文件列表 */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f && !uploading) uploadFile(f);
          }}
          className={`mt-4 rounded-xl border p-3.5 transition-colors ${
            dragging
              ? "border-primary bg-primary-soft/30"
              : "border-line bg-surface"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-ink">
              1. 站内托管文件（{files.length} 个，支持拖拽与大文件分片上传，单文件 ≤ 500MB）
            </div>
            <button
              type="button"
              onClick={openLibrary}
              className="rounded-md border border-line bg-bg px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
            >
              {libraryOpen ? "收起资源库" : "📚 从已有资源复选"}
            </button>
          </div>

          {files.length > 0 ? (
            <div className="mt-2.5 space-y-2">
              {files.map((f, i) => (
                <div
                  key={`${f.path}-${i}`}
                  className="rounded-lg border border-line bg-bg p-2.5"
                >
                  <div className="flex items-center gap-2">
                    <input
                      value={f.label}
                      onChange={(e) => {
                        const next = [...files];
                        next[i] = { ...next[i], label: e.target.value };
                        onChange({ deliveryFiles: next });
                      }}
                      placeholder="展示名称，如 项目源码包 / 通用部署文档"
                      aria-label={`第 ${i + 1} 个交付文件名称`}
                      className={inputCls}
                    />
                    <button
                      type="button"
                      disabled={i === 0}
                      onClick={() =>
                        onChange({ deliveryFiles: moveItem(files, i, i - 1) })
                      }
                      className={smallBtn}
                      title="上移"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={i === files.length - 1}
                      onClick={() =>
                        onChange({ deliveryFiles: moveItem(files, i, i + 1) })
                      }
                      className={smallBtn}
                      title="下移"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          deliveryFiles: files.filter((_, idx) => idx !== i),
                        })
                      }
                      className={dangerBtn}
                      title="移除"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    {f.path.startsWith("delivery/shared/") && (
                      <span className="rounded bg-primary-soft px-1.5 py-0.5 font-medium text-primary">
                        通用共享
                      </span>
                    )}
                    <span className="truncate font-mono">{f.path}</span>
                    {f.size ? <span>· {formatFileSize(f.size)}</span> : null}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-muted">
              暂未绑定站内文件。可上传新文件，或点右上角「从已有资源复选」复用通用手册/其他项目文件。
            </p>
          )}

          {/* 已有资源库复选面板 */}
          {libraryOpen && (
            <div className="mt-3 rounded-lg border border-dashed border-primary/40 bg-bg p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink">
                  选择站内已有文件（支持跨项目复用，不会重复占用磁盘）
                </span>
                <input
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                  placeholder="搜索文件名或关联项目..."
                  className="w-48 rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-ink focus:border-primary focus:outline-none"
                />
              </div>

              {libraryLoading ? (
                <p className="mt-2 text-xs text-muted">加载中...</p>
              ) : filteredLibrary.length === 0 ? (
                <p className="mt-2 text-xs text-muted">暂无可复用的站内文件</p>
              ) : (
                <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                  {filteredLibrary.map((lf) => {
                    const checked = selectedPaths.has(lf.path);
                    return (
                      <button
                        key={lf.path}
                        type="button"
                        onClick={() => toggleLibraryFile(lf)}
                        className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
                          checked
                            ? "border-primary bg-primary-soft/40 text-ink"
                            : "border-line bg-surface text-ink-soft hover:border-primary/50"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-ink">
                              {checked ? "☑" : "☐"} {lf.label}
                            </span>
                            {lf.shared && (
                              <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                通用共享
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-muted">
                            {formatFileSize(lf.size)}
                            {lf.refCount > 0
                              ? ` · 已被 ${lf.refCount} 个项目引用（${lf.refProjects.join("、")}）`
                              : " · 暂未被引用"}
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] font-medium text-primary">
                          {checked ? "已选" : "选择"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 上传新文件控件 */}
          <div className="mt-3 space-y-2 border-t border-line pt-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-ink-soft">
              <input
                type="checkbox"
                checked={saveAsShared}
                onChange={(e) => setSaveAsShared(e.target.checked)}
                className="rounded border-line"
              />
              <span>
                存为<strong>通用共享资源</strong>（存入{" "}
                <code className="rounded bg-bg px-1">delivery/shared/</code>
                ，方便多个项目复用，删除单项目时不会被误删）
              </span>
            </label>

            <input
              type="file"
              accept=".zip,.rar,.7z,.tar,.gz,.pdf,.txt,.md,.sql"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadFile(f);
                e.target.value = "";
              }}
              disabled={uploading}
              aria-label="上传站内托管交付文件"
              className="block w-full text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
            />

            {uploading && progress && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-ink-soft">
                  <span>
                    上传中 {progress.percent}%（{formatMb(progress.loaded)} /{" "}
                    {formatMb(progress.total)}）
                  </span>
                  <button
                    type="button"
                    onClick={cancelUpload}
                    className="text-red-500 hover:underline"
                  >
                    取消上传
                  </button>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-line">
                  <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 二、外链网盘渠道列表 */}
        <div className="mt-4 rounded-xl border border-line bg-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-ink">
              2. 外链网盘渠道（{links.length} 条，可与站内文件同时交付）
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LINK_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => addLinkPreset(preset)}
                  className="rounded-md border border-dashed border-line bg-bg px-2 py-0.5 text-[11px] text-ink-soft transition-colors hover:border-primary hover:text-primary"
                >
                  + {preset}
                </button>
              ))}
            </div>
          </div>

          {links.length === 0 ? (
            <p className="mt-2 text-xs text-muted">
              暂未配置外链渠道。点击上方快捷按钮可添加百度网盘、夸克网盘、阿里云盘等多条备用线路。
            </p>
          ) : (
            <div className="mt-2.5 space-y-2.5">
              {links.map((l, i) => (
                <div
                  key={i}
                  className="space-y-2 rounded-lg border border-line bg-bg p-3"
                >
                  <div className="flex items-center gap-2">
                    <input
                      value={l.label}
                      onChange={(e) => {
                        const next = [...links];
                        next[i] = { ...next[i], label: e.target.value };
                        onChange({ deliveryLinks: next });
                      }}
                      placeholder="渠道名，如 百度网盘 / 夸克网盘（备用）"
                      className={inputCls}
                    />
                    <input
                      value={l.code ?? ""}
                      onChange={(e) => {
                        const next = [...links];
                        next[i] = { ...next[i], code: e.target.value };
                        onChange({ deliveryLinks: next });
                      }}
                      placeholder="提取码（可选）"
                      className="w-32 shrink-0 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                    <button
                      type="button"
                      disabled={i === 0}
                      onClick={() =>
                        onChange({ deliveryLinks: moveItem(links, i, i - 1) })
                      }
                      className={smallBtn}
                      title="上移"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={i === links.length - 1}
                      onClick={() =>
                        onChange({ deliveryLinks: moveItem(links, i, i + 1) })
                      }
                      className={smallBtn}
                      title="下移"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          deliveryLinks: links.filter((_, idx) => idx !== i),
                        })
                      }
                      className={dangerBtn}
                      title="删除"
                    >
                      ✕
                    </button>
                  </div>

                  <input
                    value={l.url}
                    onChange={(e) => {
                      const next = [...links];
                      next[i] = { ...next[i], url: e.target.value };
                      onChange({ deliveryLinks: next });
                    }}
                    placeholder="https://pan.baidu.com/s/xxxx（仅支持 http/https）"
                    className={inputCls}
                  />
                  <input
                    value={l.note ?? ""}
                    onChange={(e) => {
                      const next = [...links];
                      next[i] = { ...next[i], note: e.target.value };
                      onChange({ deliveryLinks: next });
                    }}
                    placeholder="该渠道补充说明（可选，如 含演示视频 / 备用高速线路）"
                    className={inputCls}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 三、通用交付说明 */}
        <div className="mt-4">
          <label
            htmlFor="pm-delivery-note"
            className="mb-1 block text-xs font-medium text-ink-soft"
          >
            通用交付说明（展示在所有渠道下方）
          </label>
          <textarea
            id="pm-delivery-note"
            value={note}
            onChange={(e) => onChange({ deliveryNote: e.target.value })}
            rows={2}
            placeholder="含源码 + 数据库脚本；解压密码 xxxx；部署遇到问题请联系微信"
            className={inputCls}
          />
        </div>

        {/* 四、防护策略 */}
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-3">
          <div>
            <label
              htmlFor="pm-expire-mode"
              className="mb-1 block text-xs font-medium text-ink-soft"
            >
              下载链接有效期
            </label>
            <select
              id="pm-expire-mode"
              value={
                expireDays < 0
                  ? "never"
                  : expireDays === 0
                    ? "default"
                    : "custom"
              }
              onChange={(e) => {
                const v = e.target.value;
                onChange({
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
            {expireDays > 0 && (
              <input
                type="number"
                min={1}
                aria-label="自定义有效天数"
                value={expireDays}
                onChange={(e) =>
                  onChange({
                    deliveryExpireDays: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className={`${inputCls} mt-2`}
                placeholder="天数"
              />
            )}
          </div>
          <div>
            <label
              htmlFor="pm-max-downloads"
              className="mb-1 block text-xs font-medium text-ink-soft"
            >
              下载次数上限（0 = 不限，每个文件/渠道独立计次）
            </label>
            <input
              id="pm-max-downloads"
              type="number"
              min={0}
              value={maxDownloads}
              onChange={(e) =>
                onChange({
                  deliveryMaxDownloads: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className={inputCls}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
