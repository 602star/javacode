"use client";

import { useRef, useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import { formatFileSize } from "@/lib/delivery";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

const MAX_DELIVERY_BYTES = 500 * 1024 * 1024;
const CHUNK_THRESHOLD_BYTES = 10 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 5 * 1024 * 1024;

type ResourceItem = {
  path: string;
  label: string;
  size: number;
  mtime: string;
  shared: boolean;
  refCount: number;
  refProjects: string[];
};

export default function ResourcesManager() {
  const { confirmDialog } = useAdminFeedback();
  const [files, setFiles] = useState<ResourceItem[]>([]);
  const [q, setQ] = useState("");
  const [onlyShared, setOnlyShared] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [replacingPath, setReplacingPath] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    percent: number;
    loaded: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const pendingReplaceTarget = useRef<string | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const abortChunkRef = useRef<AbortController | null>(null);
  const activeUploadIdRef = useRef<string | null>(null);

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/delivery-files");
      return await res.json();
    },
    [],
    (data: { files?: ResourceItem[] }) => {
      setFiles(data.files || []);
    }
  );

  function cancelUpload() {
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    if (abortChunkRef.current) {
      abortChunkRef.current.abort();
      abortChunkRef.current = null;
      const uid = activeUploadIdRef.current;
      activeUploadIdRef.current = null;
      if (uid) {
        void fetch(
          `/api/admin/delivery-upload/chunk?uploadId=${encodeURIComponent(uid)}`,
          { method: "DELETE" }
        ).catch(() => {});
      }
    }
    setProgress(null);
    setNotice({ ok: false, text: "已取消上传" });
  }

  function uploadViaXhr(
    url: string,
    method: "POST" | "PUT",
    fd: FormData,
    file: File
  ): Promise<{ ok: boolean; status: number; data: { name?: string; path?: string; updatedProjects?: number; error?: string } }> {
    return new Promise((resolve, reject) => {
      if (xhrRef.current) xhrRef.current.abort();
      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;
      setProgress({ percent: 0, loaded: 0, total: file.size, fileName: file.name });

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          setProgress({
            percent: Math.min(100, Math.round((ev.loaded / ev.total) * 100)),
            loaded: ev.loaded,
            total: ev.total,
            fileName: file.name,
          });
        }
      };

      xhr.onload = () => {
        xhrRef.current = null;
        let data: { name?: string; path?: string; updatedProjects?: number; error?: string } = {};
        try {
          data = JSON.parse(xhr.responseText || "{}");
        } catch {
          data = {};
        }
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          data,
        });
      };

      xhr.onerror = () => {
        xhrRef.current = null;
        reject(new Error("网络错误，上传失败"));
      };

      xhr.onabort = () => {
        xhrRef.current = null;
        reject(new DOMException("Aborted", "AbortError"));
      };

      xhr.open(method, url);
      xhr.send(fd);
    });
  }

  async function uploadChunked(file: File, shared = false): Promise<{ path: string; name?: string }> {
    const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));
    const uploadId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const ac = new AbortController();
    abortChunkRef.current = ac;
    activeUploadIdRef.current = uploadId;
    setProgress({ percent: 0, loaded: 0, total: file.size, fileName: file.name });

    let lastData: { path?: string; name?: string; error?: string } = {};
    try {
      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE_BYTES;
        const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
        const blob = file.slice(start, end);
        const fd = new FormData();
        fd.append("uploadId", uploadId);
        fd.append("chunkIndex", String(i));
        fd.append("totalChunks", String(totalChunks));
        fd.append("fileName", file.name);
        fd.append("totalSize", String(file.size));
        if (shared) fd.append("shared", "1");
        fd.append("chunk", blob, file.name);
        const res = await fetch("/api/admin/delivery-upload/chunk", {
          method: "POST",
          body: fd,
          signal: ac.signal,
        });
        lastData = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(lastData.error || `第 ${i + 1}/${totalChunks} 分片上传失败`);
        }
        setProgress({
          percent: Math.min(100, Math.round((end / file.size) * 100)),
          loaded: end,
          total: file.size,
          fileName: file.name,
        });
      }
      if (!lastData.path) {
        throw new Error("分片合并未返回文件路径");
      }
      return { path: lastData.path, name: lastData.name };
    } finally {
      abortChunkRef.current = null;
      activeUploadIdRef.current = null;
    }
  }

  async function uploadShared(file: File) {
    if (file.size === 0) return;
    if (file.size > MAX_DELIVERY_BYTES) {
      setNotice({ ok: false, text: "单文件不能超过 500MB" });
      return;
    }
    setUploading(true);
    setNotice(null);
    try {
      if (file.size > CHUNK_THRESHOLD_BYTES) {
        const uploaded = await uploadChunked(file, true);
        setNotice({
          ok: true,
          text: `已分片上传通用共享资源「${uploaded.name || file.name}」，可在任意项目的交付设置中复选。`,
        });
        load();
      } else {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("shared", "1");
        const { ok, data } = await uploadViaXhr("/api/admin/delivery-upload", "POST", fd, file);
        if (ok) {
          setNotice({
            ok: true,
            text: `已上传通用共享资源「${data.name || file.name}」，可在任意项目的交付设置中复选。`,
          });
          load();
        } else {
          setNotice({ ok: false, text: data.error || "上传失败" });
        }
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setNotice({ ok: false, text: e instanceof Error ? e.message : "网络错误，上传失败" });
      }
    } finally {
      setUploading(false);
      setProgress(null);
    }
  }

  function triggerReplace(targetPath: string) {
    pendingReplaceTarget.current = targetPath;
    replaceInputRef.current?.click();
  }

  async function handleReplaceFile(file: File) {
    const targetPath = pendingReplaceTarget.current;
    pendingReplaceTarget.current = null;
    if (!targetPath) return;
    if (file.size > MAX_DELIVERY_BYTES) {
      setNotice({ ok: false, text: "替换文件不能超过 500MB" });
      return;
    }
    setReplacingPath(targetPath);
    setNotice(null);
    try {
      let ok = false;
      let data: { updatedProjects?: number; error?: string } = {};
      if (file.size > CHUNK_THRESHOLD_BYTES) {
        const uploaded = await uploadChunked(file, false);
        const res = await fetch("/api/admin/delivery-files", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetPath, uploadedPath: uploaded.path }),
        });
        ok = res.ok;
        data = await res.json().catch(() => ({}));
      } else {
        const fd = new FormData();
        fd.append("targetPath", targetPath);
        fd.append("file", file);
        const result = await uploadViaXhr("/api/admin/delivery-files", "PUT", fd, file);
        ok = result.ok;
        data = result.data;
      }
      if (ok) {
        setNotice({
          ok: true,
          text: `已原地替换「${targetPath}」，已自动同步 ${data.updatedProjects ?? 0} 个关联项目。`,
        });
        load();
      } else {
        setNotice({ ok: false, text: data.error || "替换失败" });
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setNotice({ ok: false, text: e instanceof Error ? e.message : "网络错误，替换失败" });
      }
    } finally {
      setReplacingPath(null);
      setProgress(null);
    }
  }

  async function handleRename(item: ResourceItem) {
    const next = prompt("输入新的展示名称（会同步更新所有引用该文件的项目）：", item.label);
    if (!next || next.trim() === item.label) return;
    const res = await fetch("/api/admin/delivery-files", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: item.path, label: next.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setNotice({
        ok: true,
        text: `已重命名为「${next.trim()}」，同步更新了 ${data.updatedProjects ?? 0} 个项目。`,
      });
      load();
    } else {
      setNotice({ ok: false, text: data.error || "重命名失败" });
    }
  }

  async function handleDelete(item: ResourceItem) {
    const ok = await confirmDialog({
      title: "删除未引用文件",
      message: `确定永久删除未引用的文件「${item.label}」？此操作不可恢复。`,
      danger: true,
      confirmText: "删除",
    });
    if (!ok) return;
    const res = await fetch("/api/admin/delivery-files", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: item.path }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setNotice({ ok: true, text: `已删除「${item.label}」` });
      load();
    } else {
      setNotice({ ok: false, text: data.error || "删除失败" });
    }
  }

  const filtered = files.filter((f) => {
    if (onlyShared && !f.shared) return false;
    const kw = q.trim().toLowerCase();
    if (!kw) return true;
    return (
      f.label.toLowerCase().includes(kw) ||
      f.path.toLowerCase().includes(kw) ||
      f.refProjects.some((t) => t.toLowerCase().includes(kw))
    );
  });

  const totalSize = filtered.reduce((s, f) => s + f.size, 0);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            交付资源库
          </h1>
          <p className="mt-1 text-sm text-muted">
            统一管理站内托管的通用共享资源与项目交付包；支持「原地替换升级」，一次上传全站关联项目自动生效。
          </p>
        </div>

        <label className="cursor-pointer rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover">
          {uploading ? "上传中..." : "⬆ 上传通用共享资源"}
          <input
            type="file"
            accept=".zip,.rar,.7z,.tar,.gz,.pdf,.txt,.md,.sql"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) uploadShared(f);
              e.target.value = "";
            }}
            className="hidden"
          />
        </label>
      </div>

      {/* 隐藏的原地替换文件选择器 */}
      <input
        ref={replaceInputRef}
        type="file"
        accept=".zip,.rar,.7z,.tar,.gz,.pdf,.txt,.md,.sql"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleReplaceFile(f);
          e.target.value = "";
        }}
      />

      {progress && (
        <div className="mt-4 rounded-xl border border-primary/30 bg-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-ink">
              正在上传：{progress.fileName}（{progress.percent}% ·{" "}
              {formatFileSize(progress.loaded)} / {formatFileSize(progress.total)}）
            </span>
            <button
              type="button"
              onClick={cancelUpload}
              className="shrink-0 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 font-medium text-red-600 hover:bg-red-100"
            >
              取消上传
            </button>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full bg-primary transition-all duration-150"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`mt-4 rounded-xl border px-4 py-2.5 text-sm ${
            notice.ok
              ? "border-success/30 bg-success/10 text-success"
              : "border-red-300 bg-red-50 text-red-600"
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索文件名、路径或关联项目..."
            className="w-64 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink focus:border-primary focus:outline-none"
          />
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-ink-soft">
            <input
              type="checkbox"
              checked={onlyShared}
              onChange={(e) => setOnlyShared(e.target.checked)}
            />
            仅看通用共享资源
          </label>
        </div>
        <span className="text-xs text-muted">
          共 {filtered.length} 个文件 · 合计 {formatFileSize(totalSize) || "0 B"}
        </span>
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">文件 / 路径</th>
              <th className="px-4 py-3 font-medium">大小</th>
              <th className="px-4 py-3 font-medium">引用项目</th>
              <th className="px-4 py-3 font-medium">最后更新</th>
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
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted">
                  暂无站内托管交付文件
                </td>
              </tr>
            ) : (
              filtered.map((item) => (
                <tr key={item.path} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {item.shared && (
                        <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">
                          通用共享
                        </span>
                      )}
                      <span className="font-medium text-ink">{item.label}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted">
                      {item.path}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {formatFileSize(item.size)}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {item.refCount > 0 ? (
                      <div>
                        <span className="font-medium text-ink">
                          {item.refCount} 个项目
                        </span>
                        <div className="mt-0.5 max-w-[260px] truncate text-[11px] text-muted" title={item.refProjects.join("、")}>
                          {item.refProjects.join("、")}
                        </div>
                      </div>
                    ) : (
                      <span className="text-muted">暂未被引用</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {new Date(item.mtime).toLocaleString("zh-CN")}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <button
                        type="button"
                        disabled={replacingPath === item.path}
                        onClick={() => triggerReplace(item.path)}
                        className="font-medium text-primary hover:underline disabled:opacity-40"
                      >
                        {replacingPath === item.path ? "替换中..." : "原地升级"}
                      </button>
                      {item.refCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleRename(item)}
                          className="text-ink-soft hover:text-primary hover:underline"
                        >
                          改名
                        </button>
                      )}
                      {item.refCount === 0 && (
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="text-red-500 hover:underline"
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
