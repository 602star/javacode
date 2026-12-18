import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { COVERS_DIR } from "@/lib/covers";
import { MEDIA_NAME_RE, MIME_BY_EXT } from "@/lib/media";

// standalone 在启动时枚举 public，运行期间新增的图片/视频也需要立即可访问。
// 视频支持 Range（拖动进度条 / Safari 播放必需），以流方式输出，不整文件读入内存。
export async function GET(req: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  if (!MEDIA_NAME_RE.test(name)) return new Response(null, { status: 404 });
  const ext = name.slice(name.lastIndexOf(".") + 1);
  const mime = MIME_BY_EXT[ext];
  const isVideo = mime.startsWith("video/");
  const file = path.join(COVERS_DIR, name);

  let size: number;
  try {
    size = (await fsp.stat(/*turbopackIgnore: true*/ file)).size;
  } catch {
    return new Response(null, { status: 404 });
  }

  const baseHeaders: Record<string, string> = {
    "Content-Type": mime,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=86400",
    "Accept-Ranges": "bytes",
  };

  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = req.headers.get("range");
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === "" && m[2] === "")) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    if (m[1] === "") {
      // 后缀区间：最后 N 字节
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1]);
      if (m[2] !== "") end = Math.min(end, Number(m[2]));
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    status = 206;
    baseHeaders["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  baseHeaders["Content-Length"] = String(end - start + 1);

  if (!isVideo && status === 200) {
    // 图片体积小，保持原有整体读取行为
    try {
      const data = await fsp.readFile(/*turbopackIgnore: true*/ file);
      return new Response(new Uint8Array(data), { headers: baseHeaders });
    } catch {
      return new Response(null, { status: 404 });
    }
  }

  const stream = fs.createReadStream(/*turbopackIgnore: true*/ file, { start, end });
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    status,
    headers: baseHeaders,
  });
}
