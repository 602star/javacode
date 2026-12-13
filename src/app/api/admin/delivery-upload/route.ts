import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { requireAdmin, unauthorized } from "@/lib/auth";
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
    return NextResponse.json({ error: "请选择要上传的交付文件" }, { status: 400 });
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

  // 项目目录（新建项目时可能还没 id，先放到 unassigned）
  const projectId = String(form.get("projectId") ?? "").trim() || "unassigned";
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const dir = path.join(STORAGE_DIR, safeId);
  fs.mkdirSync(dir, { recursive: true });

  const stamp = Date.now();
  const safeBase =
    rawName.replace(ext, "").replace(/[^\w\u4e00-\u9fa5.-]/g, "_").slice(0, 60) ||
    "package";
  const fileName = `${stamp}-${safeBase}${ext}`;

  try {
    fs.writeFileSync(
      path.join(dir, fileName),
      Buffer.from(await file.arrayBuffer())
    );
  } catch {
    return NextResponse.json({ error: "写入文件失败" }, { status: 500 });
  }

  const relative = path.posix.join("delivery", safeId, fileName);
  logAdmin(
    session,
    "upload.delivery",
    projectId,
    `${rawName} (${(file.size / 1024 / 1024).toFixed(1)}MB)`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    path: relative,
    size: file.size,
    name: rawName,
  });
}
