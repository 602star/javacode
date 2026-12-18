// 站内媒体（图片 / 视频）通用常量与服务端工具。
// 与 Cloudflare 兼容：单个请求体需小于 100MB（免费/Pro），因此大文件一律分片，单片 80MB。

import fs from "node:fs";
import path from "node:path";

export const MB = 1024 * 1024;
export const GB = 1024 * MB;

/** 前端分片大小（CF 单请求 100MB 上限，留出 multipart 开销余量） */
export const CHUNK_SIZE_BYTES = 80 * MB;
/** 服务端接受的单片上限（含 multipart 头开销） */
export const MAX_CHUNK_BYTES = 90 * MB;

export const MAX_IMAGE_BYTES = 100 * MB;
export const MAX_VIDEO_BYTES = 10 * GB;
/** 项目导入包（zip）上限 */
export const MAX_PACKAGE_BYTES = 20 * GB;

export const VIDEO_EXTS = ["mp4", "webm", "mov", "m4v"] as const;
export const IMAGE_EXTS = ["png", "jpg", "webp", "gif", "avif"] as const;

/** 通过文件头魔数识别真实图片格式 */
export function detectImageExt(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "png";
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return "gif";
  }
  if (
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  if (buf.toString("ascii", 4, 8) === "ftyp") {
    const brand = buf.toString("ascii", 8, 12);
    if (brand === "avif" || brand === "avis" || brand === "mif1") return "avif";
  }
  return null;
}

/** 通过文件头识别视频格式；返回扩展名（mp4/mov/m4v/webm）或 null */
export function detectVideoExt(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // WebM / MKV: EBML 头 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return "webm";
  }
  // ISO BMFF: ....ftyp
  if (buf.toString("ascii", 4, 8) === "ftyp") {
    const brand = buf.toString("ascii", 8, 12);
    if (brand === "avif" || brand === "avis" || brand === "heic" || brand === "heix") {
      return null;
    }
    if (brand === "qt  ") return "mov";
    if (brand === "M4V " || brand === "M4VH" || brand === "M4VP") return "m4v";
    return "mp4";
  }
  return null;
}

/** 读取文件前 n 字节 */
export function readHead(file: string, n = 16): Buffer {
  const fd = fs.openSync(/*turbopackIgnore: true*/ file, "r");
  try {
    const buf = Buffer.alloc(n);
    const read = fs.readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * 图片后处理：非 GIF 自动限宽（≤1600px）并转 WebP；sharp 不可用或未变小则回退原图。
 */
export async function processImage(
  raw: Buffer,
  ext: string
): Promise<{ buffer: Buffer; ext: string; savedPct: number }> {
  if (ext === "gif") return { buffer: raw, ext, savedPct: 0 };
  try {
    const sharpMod = await import("sharp");
    const compressed = await sharpMod
      .default(raw)
      .rotate()
      .resize({ width: 1600, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    if (compressed.length > 0 && compressed.length < raw.length) {
      return {
        buffer: compressed,
        ext: "webp",
        savedPct: Math.round((1 - compressed.length / raw.length) * 100),
      };
    }
  } catch {
    // sharp 异常时静默回退原图
  }
  return { buffer: raw, ext, savedPct: 0 };
}

/** 站内媒体文件名格式：{timestamp}-{8位hex}.{ext} */
export const MEDIA_NAME_RE = /^\d+-[a-f0-9]{8}\.(png|jpg|webp|gif|avif|mp4|webm|mov|m4v)$/;

export const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
};

/** 持久化存储根目录（与交付文件、封面共用） */
export const STORAGE_ROOT = process.env.APP_STORAGE_DIR
  ? path.resolve(process.env.APP_STORAGE_DIR)
  : path.join(process.cwd(), "storage");
/** 项目导入包的临时目录 */
export const IMPORT_TMP_DIR = path.join(STORAGE_ROOT, ".import-tmp");
