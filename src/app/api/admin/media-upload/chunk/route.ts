import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { requireOperator } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { COVERS_DIR } from "@/lib/covers";
import {
  MAX_IMAGE_BYTES,
  MAX_PACKAGE_BYTES,
  MAX_VIDEO_BYTES,
  detectImageExt,
  detectVideoExt,
  processImage,
  readHead,
  IMPORT_TMP_DIR,
} from "@/lib/media";
import { MEDIA_CHUNKS_DIR } from "@/lib/storage-paths";
import {
  cleanupChunkDir,
  cleanupChunkUpload,
  moveFileAtomic,
  receiveChunk,
  sanitizeUploadId,
} from "@/lib/chunked-upload";

type Kind = "image" | "video" | "package";

const LIMITS: Record<Kind, number> = {
  image: MAX_IMAGE_BYTES,
  video: MAX_VIDEO_BYTES,
  package: MAX_PACKAGE_BYTES,
};

/** 通用大文件分片上传（图片 > 80MB / 视频 / 项目导入包），基于偏移直写引擎 */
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

  const kind = String(form.get("kind") ?? "") as Kind;
  if (kind !== "image" && kind !== "video" && kind !== "package") {
    return NextResponse.json({ error: "kind 不合法" }, { status: 400 });
  }
  const chunk = form.get("chunk");
  if (!(chunk instanceof Blob)) {
    return NextResponse.json({ error: "分片参数不合法" }, { status: 400 });
  }

  const rawName = path.basename(String(form.get("fileName") ?? "file"));
  const totalChunks = Math.floor(Number(form.get("totalChunks")));
  const res = await receiveChunk({
    chunksRoot: MEDIA_CHUNKS_DIR,
    uploadId: sanitizeUploadId(form.get("uploadId")),
    chunkIndex: Math.floor(Number(form.get("chunkIndex"))),
    totalChunks,
    totalSize: Math.floor(Number(form.get("totalSize"))),
    maxTotalBytes: LIMITS[kind],
    chunk,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  if (!res.completed) {
    return NextResponse.json({ ok: true, completed: false, chunkIndex: res.chunkIndex });
  }

  try {
    const head = readHead(res.dataFile, 16);

    if (kind === "package") {
      if (!(head[0] === 0x50 && head[1] === 0x4b)) {
        return NextResponse.json({ error: "不是有效的 zip 文件" }, { status: 415 });
      }
      fs.mkdirSync(IMPORT_TMP_DIR, { recursive: true });
      const token = `${Date.now()}-${randomBytes(6).toString("hex")}`;
      await moveFileAtomic(res.dataFile, path.join(IMPORT_TMP_DIR, `${token}.zip`));
      logAdmin(session, "upload.package", token, `${rawName} (${fmt(res.totalSize)})`, getClientIp(req));
      return NextResponse.json({ ok: true, completed: true, token, size: res.totalSize });
    }

    fs.mkdirSync(COVERS_DIR, { recursive: true });
    const stamp = `${Date.now()}-${randomBytes(4).toString("hex")}`;

    if (kind === "video") {
      const ext = detectVideoExt(head);
      if (!ext) {
        return NextResponse.json(
          { error: "仅支持 MP4 / WebM / MOV / M4V 真实视频文件" },
          { status: 415 }
        );
      }
      const name = `${stamp}.${ext}`;
      await moveFileAtomic(res.dataFile, path.join(COVERS_DIR, name));
      logAdmin(session, "upload.video", name, `${ext.toUpperCase()} (${fmt(res.totalSize)}, ${totalChunks} 片)`, getClientIp(req));
      return NextResponse.json({ ok: true, completed: true, url: `/covers/${name}`, size: res.totalSize });
    }

    const raw = await fsp.readFile(res.dataFile);
    const imgExt = detectImageExt(raw);
    if (!imgExt) {
      return NextResponse.json(
        { error: "仅支持 PNG / JPG / WEBP / GIF / AVIF 真实图片文件" },
        { status: 415 }
      );
    }
    const processed = await processImage(raw, imgExt);
    const name = `${stamp}.${processed.ext}`;
    await fsp.writeFile(path.join(COVERS_DIR, name), processed.buffer);
    logAdmin(session, "upload.cover", name, `${processed.ext.toUpperCase()} (${fmt(processed.buffer.length)}, 分片)`, getClientIp(req));
    return NextResponse.json({
      ok: true,
      completed: true,
      url: `/covers/${name}`,
      size: processed.buffer.length,
      savedPct: processed.savedPct,
    });
  } catch {
    return NextResponse.json({ error: "处理上传文件失败" }, { status: 500 });
  } finally {
    cleanupChunkDir(res.dir);
  }
}

/** 取消上传时清理残留分片 */
export async function DELETE(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  if (!cleanupChunkUpload(MEDIA_CHUNKS_DIR, req.nextUrl.searchParams.get("uploadId"))) {
    return NextResponse.json({ error: "无效的 uploadId" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

function fmt(n: number): string {
  return n >= 1024 * 1024 * 1024
    ? `${(n / 1024 / 1024 / 1024).toFixed(2)}GB`
    : `${(n / 1024 / 1024).toFixed(1)}MB`;
}
