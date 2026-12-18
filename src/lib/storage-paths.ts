// 全站持久化存储路径单一定义点（避免在十余个路由/模块里重复解析环境变量）。
// 既导出加载期常量（与既有调用兼容），也提供函数形式便于测试动态切换环境变量。

import path from "node:path";

export function getDataDir(): string {
  return process.env.APP_DATA_DIR
    ? path.resolve(process.env.APP_DATA_DIR)
    : path.join(process.cwd(), "data");
}

export function getStorageRoot(): string {
  return process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR)
    : path.join(process.cwd(), "storage");
}

export function getCoversDir(): string {
  // 保留本地开发的 public/covers 路径；Docker/生产下通过 APP_STORAGE_DIR 与交付文件共用持久化卷
  return process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR, "covers")
    : path.join(process.cwd(), "public", "covers");
}

export function getDeliveryDir(): string {
  return path.join(getStorageRoot(), "delivery");
}

export function getImportTmpDir(): string {
  return path.join(getStorageRoot(), ".import-tmp");
}

export function getMediaChunksDir(): string {
  return path.join(getStorageRoot(), ".media-chunks");
}

export const DATA_DIR = getDataDir();
export const STORAGE_ROOT = getStorageRoot();
export const COVERS_DIR = getCoversDir();
export const DELIVERY_DIR = getDeliveryDir();
export const IMPORT_TMP_DIR = getImportTmpDir();
export const MEDIA_CHUNKS_DIR = getMediaChunksDir();
