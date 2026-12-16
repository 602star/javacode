import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { requireOperator } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

// 交付文件（源码包）上传：存到 storage 下，不在 public，必须凭凭证下载
const STORAGE_DIR = path.join(
  process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR)
    : path.join(process.cwd(), "storage"),
  "delivery"
);
const MAX_SIZE = 200 * 1024 * 1024; // 200MB
const ALLOWED_EXT = [
  ".zip",
  ".rar",
  ".7z",
  ".tar",
  ".gz",
  ".pdf",
  ".txt",
  ".md",
  ".sql",
];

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

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "请选择要上传的交付文件" }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "交付文件内容为空" }, { status: 400 });
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json(
      { error: `文件不能超过 ${Math.floor(MAX_SIZE / 1024 / 1024)}MB` },
      { status: 413 }
    );
  }

  const rawName = path.basename(file.name || "package.zip");
  const ext = path.extname(rawName).toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) {
    return NextResponse.json(
      { error: `仅支持 ${ALLOWED_EXT.join(" / ")} 格式` },
      { status: 415 }
    );
  }

  // 项目目录：勾选「通用共享资源」时存入 delivery/shared；新建项目尚未有 id 时先放到 unassigned
  const isShared =
    form.get("shared") === "1" || form.get("shared") === "true";
  const projectId = isShared
    ? "shared"
    : String(form.get("projectId") ?? "").trim() || "unassigned";
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const dir = path.join(STORAGE_DIR, safeId);
  fs.mkdirSync(dir, { recursive: true });

  const stamp = Date.now();
  const safeBase =
    rawName.replace(ext, "").replace(/[^\w\u4e00-\u9fa5.-]/g, "_").slice(0, 60) ||
    "package";
  const fileName = `${stamp}-${safeBase}${ext}`;
  const finalPath = path.join(dir, fileName);
  const tmpPath = `${finalPath}.tmp-${randomBytes(4).toString("hex")}`;

  // 流式写入临时文件再原子改名：避免 200MB 大包一次性占满内存，也防止中断留半成品
  let written = 0;
  const sizeGuard = new Transform({
    transform(chunk, _enc, cb) {
      written += chunk.length;
      if (written > MAX_SIZE) {
        cb(new Error("FILE_TOO_LARGE"));
        return;
      }
      cb(null, chunk);
    },
  });

  try {
    const webStream = file.stream() as unknown as WebReadableStream;
    await pipeline(
      Readable.fromWeb(webStream),
      sizeGuard,
      fs.createWriteStream(tmpPath)
    );
    fs.renameSync(tmpPath, finalPath);
  } catch (e) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup error
    }
    if (e instanceof Error && e.message === "FILE_TOO_LARGE") {
      return NextResponse.json(
        { error: `文件不能超过 ${Math.floor(MAX_SIZE / 1024 / 1024)}MB` },
        { status: 413 }
      );
    }
    return NextResponse.json({ error: "写入文件失败" }, { status: 500 });
  }

  const relative = path.posix.join("delivery", safeId, fileName);
  logAdmin(
    session,
    "upload.delivery",
    projectId,
    `${rawName} (${(written / 1024 / 1024).toFixed(1)}MB)`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    path: relative,
    size: written,
    name: rawName,
  });
}
