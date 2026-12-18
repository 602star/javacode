// 统一服务端大文件分片上传引擎（偏移直写，末尾零拼接）。
// 供 media-upload/chunk 与 delivery-upload/chunk 共用，避免超大文件在最后一片合并触发 Cloudflare 100 秒超时。

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { CHUNK_SIZE_BYTES, MAX_CHUNK_BYTES } from "@/lib/media-constants";

export type ChunkReceiveOk =
  | { ok: true; completed: false; chunkIndex: number }
  | { ok: true; completed: true; dataFile: string; dir: string; totalSize: number };

export type ChunkReceiveErr = { ok: false; status: number; error: string };
export type ChunkReceiveResult = ChunkReceiveOk | ChunkReceiveErr;

export function sanitizeUploadId(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
}

export async function moveFileAtomic(from: string, to: string): Promise<void> {
  try {
    await fsp.rename(/*turbopackIgnore: true*/ from, /*turbopackIgnore: true*/ to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    await fsp.copyFile(/*turbopackIgnore: true*/ from, /*turbopackIgnore: true*/ to);
    await fsp.unlink(/*turbopackIgnore: true*/ from);
  }
}

export function cleanupChunkDir(dir: string): void {
  try {
    fs.rmSync(/*turbopackIgnore: true*/ dir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

export function cleanupChunkUpload(chunksRoot: string, rawUploadId: unknown): boolean {
  const uploadId = sanitizeUploadId(rawUploadId);
  if (uploadId.length < 6) return false;
  cleanupChunkDir(path.join(chunksRoot, uploadId));
  return true;
}

/**
 * 接收单个分片并按偏移写入临时数据文件。
 * 若为最后一片，会校验全部分片标记和最终字节数；调用方负责在消费完 dataFile 后调用 cleanupChunkDir(dir)。
 */
export async function receiveChunk(opts: {
  chunksRoot: string;
  uploadId: string;
  chunkIndex: number;
  totalChunks: number;
  totalSize: number;
  maxTotalBytes: number;
  chunk: Blob;
  chunkSize?: number;
}): Promise<ChunkReceiveResult> {
  const chunkSize = opts.chunkSize ?? CHUNK_SIZE_BYTES;
  const maxChunks = Math.ceil(opts.maxTotalBytes / chunkSize) + 1;

  if (
    opts.uploadId.length < 6 ||
    !Number.isFinite(opts.chunkIndex) ||
    !Number.isFinite(opts.totalChunks) ||
    !Number.isFinite(opts.totalSize) ||
    opts.chunkIndex < 0 ||
    opts.totalChunks < 1 ||
    opts.totalChunks > maxChunks ||
    opts.chunkIndex >= opts.totalChunks ||
    opts.totalSize <= 0
  ) {
    return { ok: false, status: 400, error: "分片参数不合法" };
  }
  if (opts.totalSize > opts.maxTotalBytes) {
    return { ok: false, status: 413, error: "文件超过大小上限" };
  }
  if (opts.chunk.size === 0 || opts.chunk.size > MAX_CHUNK_BYTES) {
    return { ok: false, status: 413, error: "分片大小超出限制" };
  }
  const isLast = opts.chunkIndex === opts.totalChunks - 1;
  const expectedSize = isLast
    ? opts.totalSize - chunkSize * (opts.totalChunks - 1)
    : chunkSize;
  if (opts.chunk.size !== expectedSize) {
    return { ok: false, status: 400, error: "分片大小与声明不一致" };
  }

  const dir = path.join(opts.chunksRoot, opts.uploadId);
  const dataFile = path.join(dir, "data.bin");
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });

  // 流式分块按偏移写入，避免 arrayBuffer() + Buffer.from() 复制整片 80MB 内存
  const fh = await fsp.open(/*turbopackIgnore: true*/ dataFile, fs.existsSync(/*turbopackIgnore: true*/ dataFile) ? "r+" : "w+");
  try {
    let pos = opts.chunkIndex * chunkSize;
    const reader = opts.chunk.stream().getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        await fh.write(value, 0, value.byteLength, pos);
        pos += value.byteLength;
      }
    }
  } finally {
    await fh.close();
  }
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, `${opts.chunkIndex}.ok`), "");

  if (!isLast) {
    return { ok: true, completed: false, chunkIndex: opts.chunkIndex };
  }

  for (let i = 0; i < opts.totalChunks; i++) {
    if (!fs.existsSync(/*turbopackIgnore: true*/ path.join(dir, `${i}.ok`))) {
      return { ok: false, status: 400, error: `缺少第 ${i + 1} 片，请重新上传` };
    }
  }
  if (fs.statSync(/*turbopackIgnore: true*/ dataFile).size !== opts.totalSize) {
    cleanupChunkDir(dir);
    return { ok: false, status: 400, error: "文件大小校验失败，请重新上传" };
  }

  return { ok: true, completed: true, dataFile, dir, totalSize: opts.totalSize };
}
