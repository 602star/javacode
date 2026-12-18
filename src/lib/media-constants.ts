// 前后端共用的媒体上传限制与格式常量（纯 JS，不含 Node 模块，客户端/服务端均可安全引入）。
// 与 Cloudflare 兼容：单请求体需小于 100MB，因此大文件分片固定 80MB。

export const MB = 1024 * 1024;
export const GB = 1024 * MB;

/** 前端分片大小（留出 multipart 开销余量，适配 Cloudflare 100MB 单请求上限） */
export const CHUNK_SIZE_BYTES = 80 * MB;
/** 服务端接受的单片上限（含 multipart 头开销） */
export const MAX_CHUNK_BYTES = 90 * MB;

export const MAX_IMAGE_BYTES = 100 * MB;
export const MAX_VIDEO_BYTES = 10 * GB;
/** 交付文件（源码包）上限：支持分片上传最大 10GB */
export const MAX_DELIVERY_BYTES = 10 * GB;
/** 项目导入包（zip）上限 */
export const MAX_PACKAGE_BYTES = 20 * GB;

export const VIDEO_EXTS = ["mp4", "webm", "mov", "m4v"] as const;
export const IMAGE_EXTS = ["png", "jpg", "webp", "gif", "avif"] as const;

export const VIDEO_ACCEPT =
  "video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v";
export const IMAGE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,image/avif";
