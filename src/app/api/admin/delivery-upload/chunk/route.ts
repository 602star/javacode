import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { requireOperator } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { DELIVERY_DIR } from "@/lib/storage-paths";
import { MAX_DELIVERY_BYTES } from "@/lib/media-constants";
import {
  cleanupChunkDir,
  cleanupChunkUpload,
  moveFileAtomic,
  receiveChunk,
  sanitizeUploadId,
} from "@/lib/chunked-upload";

const CHUNKS_ROOT = path.join(DELIVERY_DIR, ".chunks");
const ALLOWED_EXT = new Set([
  ".zip",
  ".rar",
  ".7z",
  ".tar",
  ".gz",
  ".pdf",
  ".txt",
  ".md",
  ".sql",
]);

/** 交付文件大文件分片上传（每片 80MB、最大 10GB，与媒体共用偏移直写引擎） */
export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const rawName = path.basename(String(form.get("fileName") ?? "package.zip"));
  const ext = path.extname(rawName).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    return NextResponse.json({ error: `不支持的文件格式：${ext}` }, { status: 415 });
  }

  const chunk = form.get("chunk");
  if (!(chunk instanceof Blob)) {
    return NextResponse.json({ error: "分片参数不合法" }, { status: 400 });
  }

  const totalChunks = Math.floor(Number(form.get("totalChunks")));
  const res = await receiveChunk({
    chunksRoot: CHUNKS_ROOT,
    uploadId: sanitizeUploadId(form.get("uploadId")),
    chunkIndex: Math.floor(Number(form.get("chunkIndex"))),
    totalChunks,
    totalSize: Math.floor(Number(form.get("totalSize"))),
    maxTotalBytes: MAX_DELIVERY_BYTES,
    chunk,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  if (!res.completed) {
    return NextResponse.json({ ok: true, completed: false, chunkIndex: res.chunkIndex });
  }

  const isShared = form.get("shared") === "1" || form.get("shared") === "true";
  const projectId = isShared
    ? "shared"
    : String(form.get("projectId") ?? "").trim() || "unassigned";
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const targetDir = path.join(DELIVERY_DIR, safeId);
  fs.mkdirSync(/*turbopackIgnore: true*/ targetDir, { recursive: true });

  const safeBase =
    rawName.replace(ext, "").replace(/[^\w\u4e00-\u9fa5.-]/g, "_").slice(0, 60) ||
    "package";
  const fileName = `${Date.now()}-${safeBase}${ext}`;
  const finalPath = path.join(targetDir, fileName);

  try {
    await moveFileAtomic(res.dataFile, finalPath);
  } catch {
    return NextResponse.json({ error: "保存分片文件失败" }, { status: 500 });
  } finally {
    cleanupChunkDir(res.dir);
  }

  const relative = path.posix.join("delivery", safeId, fileName);
  logAdmin(
    session,
    "upload.delivery_chunked",
    projectId,
    `${rawName} (${(res.totalSize / 1024 / 1024).toFixed(1)}MB, ${totalChunks} 片)`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    completed: true,
    path: relative,
    size: res.totalSize,
    name: rawName,
  });
}

/** 取消分片上传时主动清理残留分片目录 */
export async function DELETE(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  if (!cleanupChunkUpload(CHUNKS_ROOT, req.nextUrl.searchParams.get("uploadId"))) {
    return NextResponse.json({ error: "无效的 uploadId" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
