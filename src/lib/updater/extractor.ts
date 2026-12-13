import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";

const execFileAsync = promisify(execFile);

/**
 * 安全解压 .tar.gz 更新包（设计基线 6.2 / 10.4）。
 *
 * 防护措施：
 * 1. 解压前使用 tar -tzf 枚举全部条目，拒绝绝对路径与 .. 路径穿越；
 * 2. 限制最大文件条目数，防范 zip/tar bomb；
 * 3. 解压后递归校验符号链接目标不得逃逸出解压根目录；
 * 4. 校验必须包含 Next.js standalone 入口 server.js。
 */

const MAX_ARCHIVE_ENTRIES = 60_000;

function assertSafeEntryPath(entry: string): void {
  const normalized = entry.replace(/\\/g, "/").trim();
  if (!normalized) return;
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`压缩包包含非法绝对路径条目: ${entry}`);
  }
  const parts = normalized.split("/");
  if (parts.some((p) => p === "..")) {
    throw new Error(`压缩包包含路径穿越条目: ${entry}`);
  }
}

function validateSymlinksInside(rootDir: string): void {
  const realRoot = fs.realpathSync(rootDir);

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        const linkTarget = fs.readlinkSync(full);
        const resolved = path.resolve(path.dirname(full), linkTarget);
        if (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep)) {
          throw new Error(`压缩包包含越界符号链接: ${e.name} -> ${linkTarget}`);
        }
      } else if (e.isDirectory()) {
        walk(full);
      }
    }
  };

  walk(realRoot);
}

/**
 * 将 .tar.gz 解压到 destDir，并返回实际包含 server.js 的应用根目录。
 */
export async function safeExtractTarGz(
  archivePath: string,
  destDir: string
): Promise<string> {
  // 1. 预检条目清单
  const { stdout } = await execFileAsync("tar", ["-tzf", archivePath], {
    maxBuffer: 32 * 1024 * 1024,
  });
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error("更新压缩包为空");
  }
  if (lines.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error(`更新压缩包条目数 (${lines.length}) 超出安全上限`);
  }
  for (const entry of lines) {
    assertSafeEntryPath(entry);
  }

  // 2. 解压至独立临时目录
  fs.mkdirSync(destDir, { recursive: true });
  await execFileAsync("tar", ["-xzf", archivePath, "-C", destDir], {
    maxBuffer: 16 * 1024 * 1024,
  });

  // 3. 校验无越界符号链接
  validateSymlinksInside(destDir);

  // 4. 定位包含 server.js 的目录（支持直接平铺或单层顶层目录）
  if (fs.existsSync(path.join(destDir, "server.js"))) {
    return destDir;
  }

  const topEntries = fs
    .readdirSync(destDir, { withFileTypes: true })
    .filter((e) => e.isDirectory());
  if (topEntries.length === 1) {
    const nested = path.join(destDir, topEntries[0].name);
    if (fs.existsSync(path.join(nested, "server.js"))) {
      return nested;
    }
  }

  throw new Error("更新包结构校验失败：未找到 Next.js 启动入口 server.js");
}
