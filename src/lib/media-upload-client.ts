// 浏览器端媒体上传：小文件单请求，大文件 80MB 分片（兼容 Cloudflare 单请求 100MB 限制）。
// 纯客户端模块，不要在服务端引入 node 模块。

export const MB = 1024 * 1024;
export const GB = 1024 * MB;
export const CHUNK_SIZE = 80 * MB;
export const MAX_IMAGE_BYTES = 100 * MB;
export const MAX_VIDEO_BYTES = 10 * GB;
export const MAX_PACKAGE_BYTES = 20 * GB;

export const VIDEO_ACCEPT = "video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v";
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/avif";

export function isVideoFile(f: File): boolean {
  return f.type.startsWith("video/") || /\.(mp4|webm|mov|m4v)$/i.test(f.name);
}
export function isImageFile(f: File): boolean {
  return f.type.startsWith("image/");
}

export function fmtBytes(n: number): string {
  if (n >= GB) return `${(n / GB).toFixed(2)}GB`;
  if (n >= MB) return `${(n / MB).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(n / 1024))}KB`;
}

export type UploadKind = "image" | "video" | "package";
export type ProgressFn = (loaded: number, total: number) => void;

export class UploadError extends Error {}

const MAX_BY_KIND: Record<UploadKind, number> = {
  image: MAX_IMAGE_BYTES,
  video: MAX_VIDEO_BYTES,
  package: MAX_PACKAGE_BYTES,
};

/** XHR 上传一个分片，便于拿到片内进度；失败自动重试 3 次 */
function postChunk(
  fd: FormData,
  onProgress: (loadedInChunk: number) => void,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/admin/media-upload/chunk");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // ignore
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else {
        const err = new UploadError(
          (data.error as string) || `上传失败（HTTP ${xhr.status}）`
        );
        // 4xx 不重试
        (err as UploadError & { fatal?: boolean }).fatal = xhr.status >= 400 && xhr.status < 500;
        reject(err);
      }
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.onabort = () => reject(new DOMException("aborted", "AbortError"));
    if (signal) {
      if (signal.aborted) {
        reject(new DOMException("aborted", "AbortError"));
        return;
      }
      signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }
    xhr.send(fd);
  });
}

/**
 * 上传媒体。image/video 返回 { url }，package 返回 { token }。
 * 图片 ≤ 80MB 走单请求（服务端 /api/admin/upload）；其余全部分片。
 */
export async function uploadMedia(
  file: File,
  kind: UploadKind,
  onProgress?: ProgressFn,
  signal?: AbortSignal
): Promise<{ url?: string; token?: string }> {
  if (file.size > MAX_BY_KIND[kind]) {
    throw new UploadError(
      `「${file.name}」超过 ${fmtBytes(MAX_BY_KIND[kind])} 上限`
    );
  }

  if (kind === "image" && file.size <= CHUNK_SIZE) {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/admin/upload", { method: "POST", body: fd, signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new UploadError(data.error || "上传失败");
    onProgress?.(file.size, file.size);
    return { url: data.url };
  }

  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  const uploadId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE, file.size);
      let lastErr: unknown;
      let data: Record<string, unknown> | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const fd = new FormData();
        fd.append("kind", kind);
        fd.append("uploadId", uploadId);
        fd.append("chunkIndex", String(i));
        fd.append("totalChunks", String(totalChunks));
        fd.append("totalSize", String(file.size));
        fd.append("fileName", file.name);
        fd.append("chunk", file.slice(start, end), file.name);
        try {
          data = await postChunk(
            fd,
            (loaded) => onProgress?.(start + loaded, file.size),
            signal
          );
          break;
        } catch (e) {
          lastErr = e;
          if (
            (e instanceof DOMException && e.name === "AbortError") ||
            (e as { fatal?: boolean }).fatal
          ) {
            throw e;
          }
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
      if (!data) {
        throw lastErr instanceof UploadError
          ? lastErr
          : new UploadError("网络错误，分片上传中断");
      }
      onProgress?.(end, file.size);
      if (data.completed) {
        return { url: data.url as string | undefined, token: data.token as string | undefined };
      }
    }
  } catch (e) {
    // 尽力清理服务端残留分片
    fetch(`/api/admin/media-upload/chunk?uploadId=${encodeURIComponent(uploadId)}`, {
      method: "DELETE",
    }).catch(() => {});
    throw e;
  }
  throw new UploadError("上传未完成");
}
