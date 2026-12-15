import fs from "node:fs";
import path from "node:path";
import { compareSemVer, isValidSemVer } from "./semver";
import type { InstalledRelease, UpdateTaskState } from "./types";

/**
 * 持久化运行时目录、独占锁、状态机与原子版本切换（设计基线 6.3 / 7.2 / 7.3）。
 *
 * 目录布局：
 * <APP_RUNTIME_DIR>/
 * ├── current -> releases/v1.2.0
 * ├── previous -> releases/v1.1.0
 * ├── releases/
 * │   ├── v1.1.0/
 * │   └── v1.2.0/
 * ├── tmp/
 * ├── update-state.json
 * └── update.lock
 */

export function getRuntimeDir(): string {
  return process.env.APP_RUNTIME_DIR
    ? path.resolve(process.env.APP_RUNTIME_DIR)
    : path.join(process.cwd(), "runtime");
}

export function getRuntimePaths() {
  const root = getRuntimeDir();
  return {
    root,
    releasesDir: path.join(root, "releases"),
    tmpDir: path.join(root, "tmp"),
    currentLink: path.join(root, "current"),
    previousLink: path.join(root, "previous"),
    stateFile: path.join(root, "update-state.json"),
    lockFile: path.join(root, "update.lock"),
  };
}

export function ensureRuntimeLayout(): { writable: boolean; error?: string } {
  const p = getRuntimePaths();
  try {
    fs.mkdirSync(p.releasesDir, { recursive: true });
    fs.mkdirSync(p.tmpDir, { recursive: true });
    fs.accessSync(p.root, fs.constants.W_OK);
    return { writable: true };
  } catch (err) {
    return {
      writable: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 由启动器在重启后恢复中断任务并释放锁，运行中的慢任务不会被超时抢占。 */
export function acquireUpdateLock(taskId: string): { ok: true } | { ok: false; error: string } {
  const { lockFile } = getRuntimePaths();
  try {
    fs.writeFileSync(lockFile, JSON.stringify({ taskId, pid: process.pid }), { flag: "wx" });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: (err as NodeJS.ErrnoException).code === "EEXIST"
        ? "已有更新、回滚或重启任务正在执行，请等待完成"
        : "无法创建更新锁，请检查磁盘空间和权限",
    };
  }
}

export function releaseUpdateLock(): void {
  const { lockFile } = getRuntimePaths();
  try {
    if (fs.existsSync(/*turbopackIgnore: true*/ lockFile)) fs.unlinkSync(/*turbopackIgnore: true*/ lockFile);
  } catch {
    // ignore
  }
}

const DEFAULT_STATE: UpdateTaskState = {
  taskId: null,
  action: null,
  phase: "idle",
  progress: 0,
  fromVersion: null,
  targetVersion: null,
  message: "空闲",
  error: null,
  actor: null,
  startedAt: null,
  updatedAt: new Date(0).toISOString(),
  finishedAt: null,
  logs: [],
};

export function readUpdateState(): UpdateTaskState {
  const { stateFile } = getRuntimePaths();
  try {
    if (!fs.existsSync(/*turbopackIgnore: true*/ stateFile)) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ stateFile, "utf8")) as Partial<UpdateTaskState>;
    return { ...DEFAULT_STATE, ...parsed };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

/** 原子写入状态文件（tmp + rename），避免重启瞬间写半截 */
export function writeUpdateState(state: UpdateTaskState): void {
  const { stateFile, tmpDir } = getRuntimePaths();
  const tmp = path.join(tmpDir, "update-state.next");
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { flush: true });
  fs.renameSync(tmp, stateFile);
}

function readSymlinkTargetName(linkPath: string): string | null {
  try {
    const raw = fs.readlinkSync(linkPath);
    return path.basename(raw);
  } catch {
    return null;
  }
}

/** 扫描持久化目录中已安装的版本列表 */
export function listInstalledReleases(): InstalledRelease[] {
  const { releasesDir, currentLink, previousLink } = getRuntimePaths();
  if (!fs.existsSync(/*turbopackIgnore: true*/ releasesDir)) return [];

  const currentDir = readSymlinkTargetName(currentLink);
  const previousDir = readSymlinkTargetName(previousLink);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(/*turbopackIgnore: true*/ releasesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const out: InstalledRelease[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || !e.name.startsWith("v") || !isValidSemVer(e.name)) continue;
    const full = path.join(releasesDir, e.name);
    let installedAt: string | null = null;
    let commit: string | null = null;
    const version = e.name.replace(/^v/i, "");

    try {
      const metaPath = path.join(full, "release-meta.json");
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
          version?: string;
          commit?: string;
          installedAt?: string;
        };
        if (meta.version !== version) continue;
        if (meta.commit) commit = meta.commit;
        if (meta.installedAt) installedAt = meta.installedAt;
      } else {
        continue;
      }
    } catch {
      continue;
    }

    out.push({
      version,
      dirName: e.name,
      isCurrent: currentDir === e.name,
      isPrevious: previousDir === e.name,
      installedAt,
      commit,
      hasServerEntry: fs.existsSync(path.join(full, "server.js")),
    });
  }

  return out.sort((a, b) => compareSemVer(b.version, a.version));
}
