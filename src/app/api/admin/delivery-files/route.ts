import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { defaultFileLabel, normalizeDeliveryFiles } from "@/lib/delivery";

const STORAGE_DIR = process.env.APP_STORAGE_DIR
  ? path.resolve(process.env.APP_STORAGE_DIR)
  : path.join(process.cwd(), "storage");
const DELIVERY_DIR = path.join(STORAGE_DIR, "delivery");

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

/** 列出站内已上传的所有交付文件（含通用共享资源与其他项目已有文件，供后台复选复用） */
export async function GET() {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const projects = db
    .prepare("SELECT id, title, delivery_file, delivery_files FROM projects")
    .all() as Array<{
    id: string;
    title: string;
    delivery_file: string | null;
    delivery_files: string | null;
  }>;

  // 统计每个路径被哪些项目引用以及它们的展示名
  const refMap = new Map<string, { titles: string[]; label?: string }>();
  for (const p of projects) {
    for (const f of normalizeDeliveryFiles(p.delivery_files, p.delivery_file)) {
      const cur = refMap.get(f.path) ?? { titles: [] };
      cur.titles.push(p.title);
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
      refProjects: (ref?.titles ?? []).slice(0, 5),
    };
  });

  // 共享资源排最前，其次按最新修改时间倒序
  files.sort((a, b) => {
    if (a.shared !== b.shared) return a.shared ? -1 : 1;
    return b.mtime.localeCompare(a.mtime);
  });

  return NextResponse.json({ files });
}
