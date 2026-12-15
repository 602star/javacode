import { COVERS_DIR } from "@/lib/covers";
import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

const MAX_SIZE = 5 * 1024 * 1024; // 5MB

/**
 * 通过文件头魔数识别真实图片格式，避免仅依赖客户端可伪造的 Content-Type。
 */
function detectImageExt(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "png";
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "jpg";
  }
  // GIF: GIF87a / GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return "gif";
  }
  // WEBP: RIFF....WEBP
  if (
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  // AVIF: ....ftypavif / ftypavis / ftypmif1
  if (buf.toString("ascii", 4, 8) === "ftyp") {
    const brand = buf.toString("ascii", 8, 12);
    if (brand === "avif" || brand === "avis" || brand === "mif1") {
      return "avif";
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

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

  if (file.size > MAX_SIZE) {
    return NextResponse.json(
      { error: "图片不能超过 5MB" },
      { status: 413 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const ext = detectImageExt(buffer);
  if (!ext) {
    return NextResponse.json(
      { error: "仅支持 PNG / JPG / WEBP / GIF / AVIF 真实图片文件" },
      { status: 415 }
    );
  }

  const dir = COVERS_DIR;
  fs.mkdirSync(dir, { recursive: true });

  const name = `${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;

  try {
    fs.writeFileSync(path.join(dir, name), buffer);
  } catch {
    return NextResponse.json({ error: "写入文件失败" }, { status: 500 });
  }

  logAdmin(
    session,
    "upload.cover",
    name,
    `${ext.toUpperCase()} (${Math.max(1, Math.round(buffer.length / 1024))}KB)`,
    getClientIp(req)
  );

  return NextResponse.json({ ok: true, url: `/covers/${name}` });
}
