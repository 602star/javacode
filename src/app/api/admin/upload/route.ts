import { COVERS_DIR } from "@/lib/covers";
import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { requireAdmin, unauthorized } from "@/lib/auth";

const MAX_SIZE = 5 * 1024 * 1024; // 5MB

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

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

  if (file.size > MAX_SIZE) {
    return NextResponse.json(
      { error: "图片不能超过 5MB" },
      { status: 413 }
    );
  }

  const ext = EXT_BY_MIME[file.type];
  if (!ext) {
    return NextResponse.json(
      { error: "仅支持 PNG / JPG / WEBP / GIF / AVIF 图片" },
      { status: 415 }
    );
  }

  const dir = COVERS_DIR;
  fs.mkdirSync(dir, { recursive: true });

  const name = `${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  try {
    fs.writeFileSync(path.join(dir, name), buffer);
  } catch {
    return NextResponse.json({ error: "写入文件失败" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, url: `/covers/${name}` });
}
