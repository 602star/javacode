import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

import { COVERS_DIR } from "@/lib/covers";
import { normalizeDeliveryFiles } from "@/lib/delivery";

const STORAGE_DIR = process.env.APP_STORAGE_DIR
  ? path.resolve(process.env.APP_STORAGE_DIR)
  : path.join(process.cwd(), "storage");
const DELIVERY_DIR = path.join(STORAGE_DIR, "delivery");

export type OrphanFile = {
  id: string; // e.g. "covers/abc.png" or "delivery/proj1/pkg.zip"
  area: "covers" | "delivery";
  shared?: boolean;
  recent?: boolean;
  sizeBytes: number;
  mtime: string;
};

// 安全保护期：24 小时内刚上传但可能尚未点击「保存」的文件默认跳过
const RECENT_GRACE_MS = 24 * 60 * 60 * 1000;

function walkFiles(dir: string, skipSubdir?: string): string[] {
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipSubdir && entry.name === skipSubdir) continue;
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function collectReferencedSet(): { covers: Set<string>; deliveries: Set<string> } {
  const db = getDb();
  const covers = new Set<string>();
  const deliveries = new Set<string>();

  const addCoverRef = (ref: string | null | undefined) => {
    if (!ref) return;
    const s = ref.trim();
    if (s.startsWith("/covers/")) {
      covers.add(s.slice("/covers/".length));
    }
  };

  const projects = db
    .prepare("SELECT cover, gallery, video_id, delivery_file, delivery_files FROM projects")
    .all() as Array<{
    cover: string | null;
    gallery: string | null;
    video_id: string | null;
    delivery_file: string | null;
    delivery_files: string | null;
  }>;

  for (const p of projects) {
    addCoverRef(p.cover);
    addCoverRef(p.video_id);
    if (p.gallery) {
      try {
        const arr = JSON.parse(p.gallery);
        if (Array.isArray(arr)) {
          for (const g of arr) if (typeof g === "string") addCoverRef(g);
        }
      } catch {
        // ignore
      }
    }
    for (const f of normalizeDeliveryFiles(p.delivery_files, p.delivery_file)) {
      deliveries.add(f.path);
    }
  }

  const settings = db
    .prepare("SELECT value FROM site_settings WHERE key IN ('wechat_qr', 'group_qr')")
    .all() as Array<{ value: string }>;
  for (const s of settings) addCoverRef(s.value);

  return { covers, deliveries };
}

/** 扫描封面目录（排除 demo/）与 storage/delivery/ 中未被数据库引用的孤儿文件 */
export async function GET(req: NextRequest) {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  const includeRecent = req.nextUrl.searchParams.get("includeRecent") === "1";
  const now = Date.now();
  const refs = collectReferencedSet();
  const orphans: OrphanFile[] = [];
  let skippedRecentCount = 0;

  for (const full of walkFiles(COVERS_DIR, "demo")) {
    const rel = path.relative(COVERS_DIR, full).replace(/\\/g, "/");
    if (!refs.covers.has(rel)) {
      const stat = fs.statSync(/*turbopackIgnore: true*/ full);
      const isRecent = now - stat.mtimeMs < RECENT_GRACE_MS;
      if (isRecent && !includeRecent) {
        skippedRecentCount += 1;
        continue;
      }
      orphans.push({
        id: `covers/${rel}`,
        area: "covers",
        recent: isRecent,
        sizeBytes: stat.size,
        mtime: stat.mtime.toISOString(),
      });
    }
  }

  for (const full of walkFiles(DELIVERY_DIR)) {
    const relFromStorage = path.relative(STORAGE_DIR, full).replace(/\\/g, "/");
    if (!refs.deliveries.has(relFromStorage)) {
      const stat = fs.statSync(/*turbopackIgnore: true*/ full);
      const isRecent = now - stat.mtimeMs < RECENT_GRACE_MS;
      if (isRecent && !includeRecent) {
        skippedRecentCount += 1;
        continue;
      }
      orphans.push({
        id: relFromStorage,
        area: "delivery",
        shared: relFromStorage.startsWith("delivery/shared/"),
        recent: isRecent,
        sizeBytes: stat.size,
        mtime: stat.mtime.toISOString(),
      });
    }
  }

  orphans.sort((a, b) => b.sizeBytes - a.sizeBytes);
  const totalBytes = orphans.reduce((s, f) => s + f.sizeBytes, 0);

  return NextResponse.json({
    orphans,
    totalBytes,
    skippedRecentCount,
    graceHours: 24,
  });
}

/** 删除指定的孤儿文件（二次校验是否仍未被引用，防止误删） */
export async function DELETE(req: NextRequest) {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  let body: { ids?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ids = Array.isArray(body.ids)
    ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 500)
    : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: "请选择要清理的文件" }, { status: 400 });
  }

  const refs = collectReferencedSet();
  let deleted = 0;
  let reclaimedBytes = 0;

  for (const id of ids) {
    if (id.includes("..")) continue;
    let abs: string | null = null;
    if (id.startsWith("covers/")) {
      const rel = id.slice("covers/".length);
      if (rel.startsWith("demo/") || refs.covers.has(rel)) continue;
      const candidate = path.resolve(COVERS_DIR, rel);
      const check = path.relative(COVERS_DIR, candidate);
      if (!check.startsWith("..") && !path.isAbsolute(check)) abs = candidate;
    } else if (id.startsWith("delivery/")) {
      if (refs.deliveries.has(id)) continue;
      const candidate = path.resolve(STORAGE_DIR, id);
      const check = path.relative(DELIVERY_DIR, candidate);
      if (!check.startsWith("..") && !path.isAbsolute(check)) abs = candidate;
    }

    if (abs && fs.existsSync(/*turbopackIgnore: true*/ abs)) {
      try {
        const stat = fs.statSync(/*turbopackIgnore: true*/ abs);
        if (stat.isFile()) {
          fs.unlinkSync(/*turbopackIgnore: true*/ abs);
          deleted += 1;
          reclaimedBytes += stat.size;
        }
      } catch {
        // 忽略单个文件删除错误
      }
    }
  }

  logAdmin(
    auth.session,
    "system.cleanup_orphans",
    `${deleted} 个文件`,
    `清理闲置文件 ${deleted} 个，释放 ${reclaimedBytes} bytes`,
    getClientIp(req),
    "warn"
  );

  return NextResponse.json({ ok: true, deleted, reclaimedBytes });
}
