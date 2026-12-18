// 项目 ZIP 包：projects.json + covers/<文件名>（站内图片 / 视频）。
// 导出流式输出，导入流式解压，均不把大文件整体读入内存；内部使用 zip64，可容纳 >4GB 视频。

import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import yazl from "yazl";
import yauzl from "yauzl";
import { COVERS_DIR } from "@/lib/covers";
import { MEDIA_NAME_RE } from "@/lib/media";
import type { ProjectPackage } from "@/lib/project-package";

const MAX_JSON_BYTES = 50 * 1024 * 1024;

/** 从项目包中收集引用到的站内媒体文件名（/covers/<name>） */
export function collectMediaNames(pkg: ProjectPackage): string[] {
  const names = new Set<string>();
  const add = (ref: unknown) => {
    if (typeof ref !== "string") return;
    const s = ref.trim();
    if (!s.startsWith("/covers/")) return;
    const name = s.slice("/covers/".length);
    if (MEDIA_NAME_RE.test(name)) names.add(name);
  };
  for (const p of pkg.projects) {
    add(p.cover);
    add(p.videoId);
    for (const g of p.gallery ?? []) add(g);
  }
  return [...names];
}

/** 构建导出 zip 的可读流；磁盘上不存在的媒体文件会被跳过 */
export function buildProjectZip(pkg: ProjectPackage): {
  stream: Readable;
  mediaCount: number;
  missing: string[];
} {
  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from(JSON.stringify(pkg, null, 2), "utf-8"), "projects.json");
  let mediaCount = 0;
  const missing: string[] = [];
  for (const name of collectMediaNames(pkg)) {
    const abs = path.join(COVERS_DIR, name);
    if (!fs.existsSync(/*turbopackIgnore: true*/ abs)) {
      missing.push(name);
      continue;
    }
    // 图片 / 视频本身已压缩，直接存储不再压缩，节省 CPU
    zip.addFile(abs, `covers/${name}`, { compress: false });
    mediaCount++;
  }
  zip.end();
  return { stream: zip.outputStream as unknown as Readable, mediaCount, missing };
}

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zf) =>
      err || !zf ? reject(err ?? new Error("open zip failed")) : resolve(zf)
    );
  });
}

function openEntry(zf: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zf.openReadStream(entry, (err, rs) =>
      err || !rs ? reject(err ?? new Error("open entry failed")) : resolve(rs)
    );
  });
}

export type ZipScan = {
  json: unknown;
  media: Array<{ name: string; size: number }>;
};

/**
 * 读取 zip：解析 projects.json，列出可导入的媒体文件。
 * 若传入 extract=true，则同时把媒体文件流式写入 COVERS_DIR（已存在的同名文件跳过）。
 */
export async function readProjectZip(
  file: string,
  opts: { extract: boolean }
): Promise<ZipScan & { extracted: number; skipped: number }> {
  const zf = await openZip(file);
  const result: ZipScan & { extracted: number; skipped: number } = {
    json: undefined,
    media: [],
    extracted: 0,
    skipped: 0,
  };
  if (opts.extract) fs.mkdirSync(COVERS_DIR, { recursive: true });

  try {
    await new Promise<void>((resolve, reject) => {
      zf.on("error", reject);
      zf.on("end", resolve);
      zf.on("entry", async (entry: yauzl.Entry) => {
        try {
          const fileName = entry.fileName;
          if (fileName === "projects.json") {
            if (entry.uncompressedSize > MAX_JSON_BYTES) {
              throw new Error("projects.json 过大");
            }
            const rs = await openEntry(zf, entry);
            const chunks: Buffer[] = [];
            for await (const c of rs) chunks.push(c as Buffer);
            result.json = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
          } else if (fileName.startsWith("covers/") && !fileName.endsWith("/")) {
            // 仅接受严格匹配命名规则的文件，天然防止 zip-slip
            const name = fileName.slice("covers/".length);
            if (MEDIA_NAME_RE.test(name)) {
              result.media.push({ name, size: entry.uncompressedSize });
              if (opts.extract) {
                const dest = path.join(COVERS_DIR, name);
                if (fs.existsSync(/*turbopackIgnore: true*/ dest)) {
                  result.skipped++;
                } else {
                  const rs = await openEntry(zf, entry);
                  const tmp = `${dest}.tmp-${process.pid}`;
                  try {
                    await pipeline(rs, fs.createWriteStream(/*turbopackIgnore: true*/ tmp));
                    fs.renameSync(/*turbopackIgnore: true*/ tmp, /*turbopackIgnore: true*/ dest);
                    result.extracted++;
                  } catch (e) {
                    fs.rmSync(/*turbopackIgnore: true*/ tmp, { force: true });
                    throw e;
                  }
                }
              }
            }
          }
          zf.readEntry();
        } catch (e) {
          reject(e);
        }
      });
      zf.readEntry();
    });
  } finally {
    zf.close();
  }
  return result;
}
