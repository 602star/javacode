import { COVERS_DIR } from "@/lib/covers";
import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { requireOperator } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { MAX_IMAGE_BYTES, detectImageExt, processImage } from "@/lib/media";

// 单请求最大 100MB；经 Cloudflare 时 >80MB 的图片由前端自动走分片上传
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
    return NextResponse.json({ error: "请选择要上传的图片" }, { status: 400 });
  }

  if (file.size === 0) {
    return NextResponse.json({ error: "图片内容为空" }, { status: 400 });
  }

  if (file.size > MAX_IMAGE_BYTES) {
    return NextResponse.json(
      { error: "图片不能超过 100MB" },
      { status: 413 }
    );
  }

  const rawBuffer = Buffer.from(await file.arrayBuffer());
  let ext = detectImageExt(rawBuffer);
  if (!ext) {
    return NextResponse.json(
      { error: "仅支持 PNG / JPG / WEBP / GIF / AVIF 真实图片文件" },
      { status: 415 }
    );
  }

  const processed = await processImage(rawBuffer, ext);
  const outBuffer = processed.buffer;
  ext = processed.ext;
  const savedPct = processed.savedPct;

  const dir = COVERS_DIR;
  fs.mkdirSync(dir, { recursive: true });

  const name = `${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;

  try {
    fs.writeFileSync(path.join(dir, name), outBuffer);
  } catch {
    return NextResponse.json({ error: "写入文件失败" }, { status: 500 });
  }

  logAdmin(
    session,
    "upload.cover",
    name,
    `${ext.toUpperCase()} (${Math.max(1, Math.round(outBuffer.length / 1024))}KB${savedPct > 0 ? `, 压缩省 ${savedPct}%` : ""})`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    url: `/covers/${name}`,
    size: outBuffer.length,
    savedPct,
  });
}
