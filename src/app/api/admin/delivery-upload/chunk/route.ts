import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { requireOperator } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

const STORAGE_DIR = path.join(
  process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR)
    : path.join(process.cwd(), "storage"),
  "delivery"
);
const CHUNKS_ROOT = path.join(STORAGE_DIR, ".chunks");
const MAX_TOTAL_BYTES = 500 * 1024 * 1024; // 分片上传支持最大 500MB
const MAX_CHUNK_BYTES = 10 * 1024 * 1024; // 单片最大 10MB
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

/**
 * 大文件分片上传（每片 5MB，全部就绪后按序流式合并并原子改名）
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

  const uploadId = String(form.get("uploadId") ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  const chunkIndex = Math.floor(Number(form.get("chunkIndex")));
  const totalChunks = Math.floor(Number(form.get("totalChunks")));
  const rawName = path.basename(String(form.get("fileName") ?? "package.zip"));
  const chunk = form.get("chunk");

  if (
    !uploadId ||
    uploadId.length < 6 ||
    !Number.isFinite(chunkIndex) ||
    !Number.isFinite(totalChunks) ||
    chunkIndex < 0 ||
    totalChunks < 1 ||
    totalChunks > 200 ||
    chunkIndex >= totalChunks ||
    !(chunk instanceof Blob)
  ) {
    return NextResponse.json({ error: "分片参数不合法" }, { status: 400 });
  }

  if (chunk.size === 0 || chunk.size > MAX_CHUNK_BYTES) {
    return NextResponse.json({ error: "分片大小超出限制" }, { status: 413 });
  }

  const ext = path.extname(rawName).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    return NextResponse.json({ error: `不支持的文件格式：${ext}` }, { status: 415 });
  }

  const chunkDir = path.join(CHUNKS_ROOT, uploadId);
  fs.mkdirSync(/*turbopackIgnore: true*/ chunkDir, { recursive: true });

  const partPath = path.join(chunkDir, `${String(chunkIndex).padStart(5, "0")}.part`);
  const buf = Buffer.from(await chunk.arrayBuffer());
  fs.writeFileSync(/*turbopackIgnore: true*/ partPath, buf);

  // 未到最后一片，直接返回确认
  if (chunkIndex < totalChunks - 1) {
    return NextResponse.json({ ok: true, completed: false, chunkIndex });
  }

  // 检查全部分片是否存在且总大小不超限
  let totalBytes = 0;
  const partPaths: string[] = [];
  for (let i = 0; i < totalChunks; i++) {
    const p = path.join(chunkDir, `${String(i).padStart(5, "0")}.part`);
    if (!fs.existsSync(/*turbopackIgnore: true*/ p)) {
      return NextResponse.json({ error: `缺少第 ${i + 1} 片，请重新上传` }, { status: 400 });
    }
    const stat = fs.statSync(/*turbopackIgnore: true*/ p);
    totalBytes += stat.size;
    if (totalBytes > MAX_TOTAL_BYTES) {
      fs.rmSync(/*turbopackIgnore: true*/ chunkDir, { recursive: true, force: true });
      return NextResponse.json({ error: "合并后文件超过 500MB 上限" }, { status: 413 });
    }
    partPaths.push(p);
  }

  const isShared = form.get("shared") === "1" || form.get("shared") === "true";
  const projectId = isShared
    ? "shared"
    : String(form.get("projectId") ?? "").trim() || "unassigned";
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const targetDir = path.join(STORAGE_DIR, safeId);
  fs.mkdirSync(/*turbopackIgnore: true*/ targetDir, { recursive: true });

  const safeBase =
    rawName.replace(ext, "").replace(/[^\w\u4e00-\u9fa5.-]/g, "_").slice(0, 60) ||
    "package";
  const fileName = `${Date.now()}-${safeBase}${ext}`;
  const finalPath = path.join(targetDir, fileName);
  const tmpFinal = `${finalPath}.tmp-merge`;

  let ws: fs.WriteStream | null = null;
  try {
    ws = fs.createWriteStream(/*turbopackIgnore: true*/ tmpFinal);
    let wsError: Error | null = null;
    let rejectActive: ((err: Error) => void) | null = null;
    ws.on("error", (err) => {
      wsError = err;
      ws?.destroy();
      if (rejectActive) {
        const r = rejectActive;
        rejectActive = null;
        r(err);
      }
    });

    for (const p of partPaths) {
      if (wsError) throw wsError;
      await new Promise<void>((resolve, reject) => {
        const rs = fs.createReadStream(/*turbopackIgnore: true*/ p);
        const fail = (err: Error) => {
          rejectActive = null;
          rs.destroy();
          reject(err);
        };
        rejectActive = fail;
        rs.on("error", fail);
        rs.on("end", () => {
          rejectActive = null;
          if (wsError) {
            reject(wsError);
          } else {
            resolve();
          }
        });
        rs.pipe(ws!, { end: false });
      });
    }
    if (wsError) throw wsError;
    await new Promise<void>((resolve, reject) => {
      rejectActive = (err) => {
        rejectActive = null;
        reject(err);
      };
      ws!.end(() => {
        rejectActive = null;
        if (wsError) {
          reject(wsError);
        } else {
          resolve();
        }
      });
    });
    fs.renameSync(/*turbopackIgnore: true*/ tmpFinal, /*turbopackIgnore: true*/ finalPath);
  } catch {
    try {
      ws?.destroy();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(/*turbopackIgnore: true*/ tmpFinal, { force: true });
    } catch {
      // ignore
    }
    return NextResponse.json({ error: "合并分片失败" }, { status: 500 });
  } finally {
    try {
      fs.rmSync(/*turbopackIgnore: true*/ chunkDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  const relative = path.posix.join("delivery", safeId, fileName);
  logAdmin(
    session,
    "upload.delivery_chunked",
    projectId,
    `${rawName} (${(totalBytes / 1024 / 1024).toFixed(1)}MB, ${totalChunks} 片)`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    completed: true,
    path: relative,
    size: totalBytes,
    name: rawName,
  });
}

/** 取消分片上传时主动清理残留分片目录 */
export async function DELETE(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const uploadId = (req.nextUrl.searchParams.get("uploadId") ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  if (!uploadId || uploadId.length < 6) {
    return NextResponse.json({ error: "无效的 uploadId" }, { status: 400 });
  }
  const chunkDir = path.join(CHUNKS_ROOT, uploadId);
  try {
    fs.rmSync(/*turbopackIgnore: true*/ chunkDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
  return NextResponse.json({ ok: true });
}
