import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import {
  defaultFileLabel,
  deliveryFilesToColumn,
  normalizeDeliveryFiles,
  normalizeDeliveryPath,
} from "@/lib/delivery";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

const STORAGE_DIR = process.env.APP_STORAGE_DIR
  ? path.resolve(process.env.APP_STORAGE_DIR)
  : path.join(process.cwd(), "storage");
const DELIVERY_DIR = path.join(STORAGE_DIR, "delivery");

const MAX_BYTES = 200 * 1024 * 1024;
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

function walkDeliveryFiles(dir: string): string[] {
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(/*turbopackIgnore: true*/ dir, {
    withFileTypes: true,
  })) {
    if (entry.name.startsWith(".") || entry.name.includes(".tmp-")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkDeliveryFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function resolveSafeDeliveryAbs(relPath: string): string | null {
  const norm = normalizeDeliveryPath(relPath);
  if (!norm) return null;
  const abs = path.resolve(STORAGE_DIR, norm);
  const rel = path.relative(DELIVERY_DIR, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return abs;
}

/** 列出站内已上传的所有交付文件（含通用共享资源与其他项目已有文件，供后台复选复用与资源库管理） */
export async function GET() {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const db = getDb();
  const projects = db
    .prepare("SELECT id, title, delivery_file, delivery_files FROM projects")
    .all() as Array<{
    id: string;
    title: string;
    delivery_file: string | null;
    delivery_files: string | null;
  }>;

  const refMap = new Map<
    string,
    { titles: string[]; ids: string[]; label?: string }
  >();
  for (const p of projects) {
    for (const f of normalizeDeliveryFiles(p.delivery_files, p.delivery_file)) {
      const cur = refMap.get(f.path) ?? { titles: [], ids: [] };
      cur.titles.push(p.title);
      cur.ids.push(p.id);
      if (!cur.label && f.label) cur.label = f.label;
      refMap.set(f.path, cur);
    }
  }

  const files = walkDeliveryFiles(DELIVERY_DIR).map((full) => {
    const rel = path.relative(STORAGE_DIR, full).replace(/\\/g, "/");
    const stat = fs.statSync(/*turbopackIgnore: true*/ full);
    const ref = refMap.get(rel);
    return {
      path: rel,
      label: ref?.label || defaultFileLabel(rel),
      size: stat.size,
      mtime: stat.mtime.toISOString(),
      shared: rel.startsWith("delivery/shared/"),
      refCount: ref?.titles.length ?? 0,
      refProjects: (ref?.titles ?? []).slice(0, 8),
      refProjectIds: (ref?.ids ?? []).slice(0, 8),
    };
  });

  files.sort((a, b) => {
    if (a.shared !== b.shared) return a.shared ? -1 : 1;
    return b.mtime.localeCompare(a.mtime);
  });

  return NextResponse.json({ files });
}

/** 原地覆盖替换指定交付文件（所有引用它的项目自动同步获得新版与最新文件大小） */
export async function PUT(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const contentType = req.headers.get("content-type") || "";
  let targetPath = "";
  let newSize = 0;

  if (contentType.includes("application/json")) {
    // 大文件（最大 500MB）分片上传完成后，直接原子替换目标路径
    let body: { targetPath?: string; uploadedPath?: string };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
    }
    targetPath = normalizeDeliveryPath(body.targetPath) ?? "";
    const uploadedPath = normalizeDeliveryPath(body.uploadedPath);
    if (!targetPath || !uploadedPath || targetPath === uploadedPath) {
      return NextResponse.json({ error: "缺少有效的目标路径或已上传文件路径" }, { status: 400 });
    }
    const targetAbs = resolveSafeDeliveryAbs(targetPath);
    const srcAbs = resolveSafeDeliveryAbs(uploadedPath);
    if (!targetAbs || !fs.existsSync(/*turbopackIgnore: true*/ targetAbs)) {
      return NextResponse.json({ error: "目标文件不存在" }, { status: 404 });
    }
    if (!srcAbs || !fs.existsSync(/*turbopackIgnore: true*/ srcAbs)) {
      return NextResponse.json({ error: "已上传的替换文件不存在" }, { status: 404 });
    }
    const targetExt = path.extname(targetAbs).toLowerCase();
    const srcExt = path.extname(srcAbs).toLowerCase();
    if (targetExt && srcExt && targetExt !== srcExt) {
      try {
        fs.unlinkSync(/*turbopackIgnore: true*/ srcAbs);
      } catch {
        // ignore
      }
      return NextResponse.json(
        { error: `原地替换需保持相同文件格式（当前为 ${targetExt}，上传为 ${srcExt}）` },
        { status: 400 }
      );
    }
    try {
      newSize = fs.statSync(/*turbopackIgnore: true*/ srcAbs).size;
      fs.renameSync(/*turbopackIgnore: true*/ srcAbs, /*turbopackIgnore: true*/ targetAbs);
    } catch (e) {
      return NextResponse.json(
        { error: `覆盖写入失败：${e instanceof Error ? e.message : String(e)}` },
        { status: 500 }
      );
    }
  } else {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
    }

    targetPath = normalizeDeliveryPath(form.get("targetPath")) ?? "";
    const file = form.get("file");
    if (!targetPath || !(file instanceof File)) {
      return NextResponse.json({ error: "缺少目标路径或替换文件" }, { status: 400 });
    }

    const abs = resolveSafeDeliveryAbs(targetPath);
    if (!abs || !fs.existsSync(/*turbopackIgnore: true*/ abs)) {
      return NextResponse.json({ error: "目标文件不存在" }, { status: 404 });
    }

    if (file.size === 0) {
      return NextResponse.json({ error: "替换文件为空" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "单次直传不能超过 200MB，请使用分片替换" }, { status: 400 });
    }

    const targetExt = path.extname(abs).toLowerCase();
    const newExt = path.extname(file.name || "").toLowerCase();
    if (newExt && !ALLOWED_EXT.has(newExt)) {
      return NextResponse.json({ error: `不支持的文件类型：${newExt}` }, { status: 400 });
    }
    if (targetExt && newExt && targetExt !== newExt) {
      return NextResponse.json(
        { error: `原地替换需保持相同文件格式（当前为 ${targetExt}，上传为 ${newExt}）` },
        { status: 400 }
      );
    }

    const tmpPath = `${abs}.tmp-${Date.now()}`;
    try {
      const buf = Buffer.from(await file.arrayBuffer());
      fs.writeFileSync(/*turbopackIgnore: true*/ tmpPath, buf);
      fs.renameSync(/*turbopackIgnore: true*/ tmpPath, /*turbopackIgnore: true*/ abs);
      newSize = file.size;
    } catch (e) {
      try {
        if (fs.existsSync(/*turbopackIgnore: true*/ tmpPath)) {
          fs.unlinkSync(/*turbopackIgnore: true*/ tmpPath);
        }
      } catch {
        // ignore
      }
      return NextResponse.json(
        { error: `覆盖写入失败：${e instanceof Error ? e.message : String(e)}` },
        { status: 500 }
      );
    }
  }

  // 同步刷新所有引用该路径的项目的 delivery_files 中的文件大小
  const db = getDb();
  const rows = db
    .prepare("SELECT id, delivery_file, delivery_files FROM projects")
    .all() as Array<{
    id: string;
    delivery_file: string | null;
    delivery_files: string | null;
  }>;

  let updatedProjects = 0;
  const upd = db.prepare("UPDATE projects SET delivery_files = ? WHERE id = ?");
  db.transaction(() => {
    for (const r of rows) {
      const list = normalizeDeliveryFiles(r.delivery_files, r.delivery_file);
      let hit = false;
      const next = list.map((item) => {
        if (item.path === targetPath) {
          hit = true;
          return { ...item, size: newSize };
        }
        return item;
      });
      if (hit) {
        upd.run(deliveryFilesToColumn(next), r.id);
        updatedProjects += 1;
      }
    }
  })();

  logAdmin(
    session,
    "resource.replace",
    targetPath,
    `原地替换交付文件（新大小 ${newSize} bytes，同步 ${updatedProjects} 个项目）`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    path: targetPath,
    size: newSize,
    updatedProjects,
  });
}

/** 批量重命名所有引用该路径的项目中的展示名称 */
export async function PATCH(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: { path?: string; label?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const targetPath = normalizeDeliveryPath(body.path);
  const label = String(body.label ?? "").trim().slice(0, 80);
  if (!targetPath || !label) {
    return NextResponse.json({ error: "路径和展示名称不能为空" }, { status: 400 });
  }

  const db = getDb();
  const rows = db
    .prepare("SELECT id, delivery_file, delivery_files FROM projects")
    .all() as Array<{
    id: string;
    delivery_file: string | null;
    delivery_files: string | null;
  }>;

  let updatedProjects = 0;
  const upd = db.prepare("UPDATE projects SET delivery_files = ? WHERE id = ?");
  db.transaction(() => {
    for (const r of rows) {
      const list = normalizeDeliveryFiles(r.delivery_files, r.delivery_file);
      let hit = false;
      const next = list.map((item) => {
        if (item.path === targetPath) {
          hit = true;
          return { ...item, label };
        }
        return item;
      });
      if (hit) {
        upd.run(deliveryFilesToColumn(next), r.id);
        updatedProjects += 1;
      }
    }
  })();

  logAdmin(
    session,
    "resource.rename",
    targetPath,
    `重命名为「${label}」（同步 ${updatedProjects} 个项目）`,
    getClientIp(req)
  );

  return NextResponse.json({ ok: true, updatedProjects });
}

/** 删除未被任何项目引用的交付文件 */
export async function DELETE(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: { path?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const targetPath = normalizeDeliveryPath(body.path);
  if (!targetPath) {
    return NextResponse.json({ error: "无效的文件路径" }, { status: 400 });
  }

  const abs = resolveSafeDeliveryAbs(targetPath);
  if (!abs || !fs.existsSync(/*turbopackIgnore: true*/ abs)) {
    return NextResponse.json({ error: "文件不存在" }, { status: 404 });
  }

  const db = getDb();
  const rows = db
    .prepare("SELECT title, delivery_file, delivery_files FROM projects")
    .all() as Array<{
    title: string;
    delivery_file: string | null;
    delivery_files: string | null;
  }>;

  const refs: string[] = [];
  for (const r of rows) {
    if (
      normalizeDeliveryFiles(r.delivery_files, r.delivery_file).some(
        (f) => f.path === targetPath
      )
    ) {
      refs.push(r.title);
    }
  }
  if (refs.length > 0) {
    return NextResponse.json(
      {
        error: `该文件正被 ${refs.length} 个项目引用（${refs.slice(0, 3).join("、")}），请先在项目中移除引用后再删除`,
      },
      { status: 409 }
    );
  }

  fs.unlinkSync(/*turbopackIgnore: true*/ abs);
  logAdmin(
    session,
    "resource.delete",
    targetPath,
    "删除未引用的交付文件",
    getClientIp(req),
    "warn"
  );
  return NextResponse.json({ ok: true });
}
