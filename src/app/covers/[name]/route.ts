import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { COVERS_DIR } from "@/lib/covers";
import { MEDIA_NAME_RE, MIME_BY_EXT } from "@/lib/media";

async function resolveMedia(name: string) {
  if (!MEDIA_NAME_RE.test(name)) return null;
  const ext = name.slice(name.lastIndexOf(".") + 1);
  const mime = MIME_BY_EXT[ext];
  const file = path.join(COVERS_DIR, name);
  try {
    const stat = await fsp.stat(/*turbopackIgnore: true*/ file);
    if (!stat.isFile()) return null;
    return { file, mime, size: stat.size };
  } catch {
    return null;
  }
}

function makeBaseHeaders(mime: string, length: number): Record<string, string> {
  return {
    "Content-Type": mime,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=86400",
    "Accept-Ranges": "bytes",
    "Content-Length": String(length),
  };
}

/** 轻量 HEAD：只 stat 不开文件流，供播放器与 Cloudflare 探测元数据 */
export async function HEAD(_req: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  const info = await resolveMedia(name);
  if (!info) return new Response(null, { status: 404 });
  return new Response(null, {
    status: 200,
    headers: makeBaseHeaders(info.mime, info.size),
  });
}

// standalone 在启动时枚举 public，运行期间新增的图片/视频也需要立即可访问。
// 统一流式输出并支持 Range（拖动进度条 / Safari 播放必需），避免 100MB 大图整文件读入内存。
export async function GET(req: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  const info = await resolveMedia(name);
  if (!info) return new Response(null, { status: 404 });

  const { file, mime, size } = info;
  if (size === 0) {
    return new Response(null, { status: 200, headers: makeBaseHeaders(mime, 0) });
  }

  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = req.headers.get("range");
  const headers = makeBaseHeaders(mime, size);

  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === "" && m[2] === "")) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    if (m[1] === "") {
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1]);
      if (m[2] !== "") end = Math.min(end, Number(m[2]));
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    headers["Content-Length"] = String(end - start + 1);
  }

  const stream = fs.createReadStream(/*turbopackIgnore: true*/ file, { start, end });
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    status,
    headers,
  });
}
