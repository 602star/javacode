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
  CHUNK_SIZE_BYTES,
  MAX_CHUNK_BYTES,
  MAX_IMAGE_BYTES,
  MAX_PACKAGE_BYTES,
  MAX_VIDEO_BYTES,
  detectImageExt,
  detectVideoExt,
  processImage,
  readHead,
  STORAGE_ROOT,
  IMPORT_TMP_DIR,
} from "@/lib/media";

const CHUNKS_ROOT = path.join(STORAGE_ROOT, ".media-chunks");

type Kind = "image" | "video" | "package";

const LIMITS: Record<Kind, number> = {
  image: MAX_IMAGE_BYTES,
  video: MAX_VIDEO_BYTES,
  package: MAX_PACKAGE_BYTES,
};

/**
 * 通用大文件分片上传（图片 > 80MB / 视频 / 项目导入包）。
 * 每片按偏移直接写入同一个预分配文件，最后一片只做校验与改名，
 * 避免超大文件在最后一个请求里合并而触发 Cloudflare 的 100 秒超时。
 */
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
  const uploadId = String(form.get("uploadId") ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  const chunkIndex = Math.floor(Number(form.get("chunkIndex")));
  const totalChunks = Math.floor(Number(form.get("totalChunks")));
  const totalSize = Math.floor(Number(form.get("totalSize")));
  const rawName = path.basename(String(form.get("fileName") ?? "file"));
  const chunk = form.get("chunk");

  const maxChunks = Math.ceil(LIMITS[kind] / CHUNK_SIZE_BYTES) + 1;
  if (
    uploadId.length < 6 ||
    !Number.isFinite(chunkIndex) ||
    !Number.isFinite(totalChunks) ||
    !Number.isFinite(totalSize) ||
    chunkIndex < 0 ||
    totalChunks < 1 ||
    totalChunks > maxChunks ||
    chunkIndex >= totalChunks ||
    totalSize <= 0 ||
    !(chunk instanceof Blob)
  ) {
    return NextResponse.json({ error: "分片参数不合法" }, { status: 400 });
  }
  if (totalSize > LIMITS[kind]) {
    return NextResponse.json({ error: "文件超过大小上限" }, { status: 413 });
  }
  if (chunk.size === 0 || chunk.size > MAX_CHUNK_BYTES) {
    return NextResponse.json({ error: "分片大小超出限制" }, { status: 413 });
  }
  const isLast = chunkIndex === totalChunks - 1;
  const expectedSize = isLast
    ? totalSize - CHUNK_SIZE_BYTES * (totalChunks - 1)
    : CHUNK_SIZE_BYTES;
  if (chunk.size !== expectedSize) {
    return NextResponse.json({ error: "分片大小与声明不一致" }, { status: 400 });
  }

  const dir = path.join(CHUNKS_ROOT, uploadId);
  const dataFile = path.join(dir, "data.bin");
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });

  // 按偏移写入
  const buf = Buffer.from(await chunk.arrayBuffer());
  const fh = await fsp.open(dataFile, fs.existsSync(dataFile) ? "r+" : "w+");
  try {
    await fh.write(buf, 0, buf.length, chunkIndex * CHUNK_SIZE_BYTES);
  } finally {
    await fh.close();
  }
  fs.writeFileSync(path.join(dir, `${chunkIndex}.ok`), "");

  if (!isLast) {
    return NextResponse.json({ ok: true, completed: false, chunkIndex });
  }

  // 最后一片：校验所有分片均已到达
  for (let i = 0; i < totalChunks; i++) {
    if (!fs.existsSync(path.join(dir, `${i}.ok`))) {
      return NextResponse.json(
        { error: `缺少第 ${i + 1} 片，请重新上传` },
        { status: 400 }
      );
    }
  }
  if (fs.statSync(dataFile).size !== totalSize) {
    fs.rmSync(dir, { recursive: true, force: true });
    return NextResponse.json({ error: "文件大小校验失败，请重新上传" }, { status: 400 });
  }

  try {
    const head = readHead(dataFile, 16);

    if (kind === "package") {
      if (!(head[0] === 0x50 && head[1] === 0x4b)) {
        return NextResponse.json({ error: "不是有效的 zip 文件" }, { status: 415 });
      }
      fs.mkdirSync(IMPORT_TMP_DIR, { recursive: true });
      const token = `${Date.now()}-${randomBytes(6).toString("hex")}`;
      await moveFile(dataFile, path.join(IMPORT_TMP_DIR, `${token}.zip`));
      logAdmin(session, "upload.package", token, `${rawName} (${fmt(totalSize)})`, getClientIp(req));
      return NextResponse.json({ ok: true, completed: true, token, size: totalSize });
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
      await moveFile(dataFile, path.join(COVERS_DIR, name));
      logAdmin(session, "upload.video", name, `${ext.toUpperCase()} (${fmt(totalSize)}, ${totalChunks} 片)`, getClientIp(req));
      return NextResponse.json({ ok: true, completed: true, url: `/covers/${name}`, size: totalSize });
    }

    // image
    const raw = await fsp.readFile(dataFile);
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
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

/** 取消上传时清理残留分片 */
export async function DELETE(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const uploadId = (req.nextUrl.searchParams.get("uploadId") ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  if (uploadId.length < 6) {
    return NextResponse.json({ error: "无效的 uploadId" }, { status: 400 });
  }
  try {
    fs.rmSync(path.join(CHUNKS_ROOT, uploadId), { recursive: true, force: true });
  } catch {
    // ignore
  }
  return NextResponse.json({ ok: true });
}

function fmt(n: number): string {
  return n >= 1024 * 1024 * 1024
    ? `${(n / 1024 / 1024 / 1024).toFixed(2)}GB`
    : `${(n / 1024 / 1024).toFixed(1)}MB`;
}

async function moveFile(from: string, to: string) {
  try {
    await fsp.rename(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    await fsp.copyFile(from, to);
    await fsp.unlink(from);
  }
}
