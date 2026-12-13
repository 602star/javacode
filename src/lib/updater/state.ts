import fs from "node:fs";
import path from "node:path";
import { getNumberSetting } from "@/lib/settings";
import { compareSemVer } from "./semver";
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

/** 独占更新锁：wx 原子创建，超时 15 分钟视为孤儿锁自动回收 */
const LOCK_STALE_MS = 15 * 60 * 1000;

export function acquireUpdateLock(taskId: string): { ok: true } | { ok: false; error: string } {
  const { lockFile } = getRuntimePaths();
  ensureRuntimeLayout();

  const tryCreate = () => {
    const payload = JSON.stringify({
      taskId,
      pid: process.pid,
      acquiredAt: new Date().toISOString(),
    });
    fs.writeFileSync(lockFile, payload, { encoding: "utf8", flag: "wx" });
  };

  try {
    tryCreate();
    return { ok: true };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
      return { ok: false, error: `无法创建更新锁: ${err instanceof Error ? err.message : String(err)}` };
    }
    // 检查锁是否过期
    try {
      const st = fs.statSync(/*turbopackIgnore: true*/ lockFile);
      if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
        fs.unlinkSync(lockFile);
        tryCreate();
        return { ok: true };
      }
    } catch {
      // ignore
    }
    return { ok: false, error: "当前已有更新或回滚任务正在执行，请等待完成后再试" };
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
  try {
    fs.mkdirSync(tmpDir, { recursive: true });
    const tmp = path.join(tmpDir, `state-${Date.now()}.json`);
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmp, stateFile);
  } catch {
    // ignore
  }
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
    if (!e.isDirectory()) continue;
    const full = path.join(releasesDir, e.name);
    let installedAt: string | null = null;
    let commit: string | null = null;
    let version = e.name.replace(/^v/i, "");

    try {
      const metaPath = path.join(full, "release-meta.json");
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
          version?: string;
          commit?: string;
          installedAt?: string;
        };
        if (meta.version) version = meta.version.replace(/^v/i, "");
        if (meta.commit) commit = meta.commit;
        if (meta.installedAt) installedAt = meta.installedAt;
      } else {
        installedAt = new Date(fs.statSync(full).mtimeMs).toISOString();
      }
    } catch {
      // ignore
    }

    out.push({
      version,
      dirName: e.name,
      path: full,
      isCurrent: currentDir === e.name,
      isPrevious: previousDir === e.name,
      installedAt,
      commit,
      hasServerEntry: fs.existsSync(path.join(full, "server.js")),
    });
  }

  return out.sort((a, b) => compareSemVer(b.version, a.version));
}

/** 同文件系统内临时软链接 + rename 原子切换软链接（设计基线 6.3） */
function atomicSymlinkSwitch(linkPath: string, relativeTarget: string): void {
  const tmpLink = `${linkPath}.next.${Date.now()}`;
  try {
    if (fs.existsSync(tmpLink)) fs.unlinkSync(tmpLink);
  } catch {
    // ignore
  }
  fs.symlinkSync(relativeTarget, tmpLink);
  fs.renameSync(tmpLink, linkPath);
}

/** 原子切换 current -> releases/<targetDirName>，并将原 current 记为 previous */
export function switchCurrentRelease(targetDirName: string): {
  previousDirName: string | null;
} {
  const { releasesDir, currentLink, previousLink } = getRuntimePaths();
  const targetAbs = path.join(releasesDir, targetDirName);
  if (!fs.existsSync(path.join(targetAbs, "server.js"))) {
    throw new Error(`目标版本目录 ${targetDirName} 缺少 server.js，拒绝切换`);
  }

  const prevDir = readSymlinkTargetName(currentLink);
  if (prevDir && prevDir !== targetDirName) {
    atomicSymlinkSwitch(previousLink, path.join("releases", prevDir));
  }
  atomicSymlinkSwitch(currentLink, path.join("releases", targetDirName));

  return { previousDirName: prevDir };
}

/** 清理旧版本目录：默认保留最近 N 个（不删除 current 和 previous） */
export function pruneOldReleases(): number {
  const keep = Math.max(getNumberSetting("update_keep_releases", 3), 2);
  const installed = listInstalledReleases();
  let removed = 0;

  // 保护 current、previous 以及最新的 keep 个版本
  const protectedDirs = new Set<string>();
  for (const r of installed.slice(0, keep)) protectedDirs.add(r.dirName);
  for (const r of installed) {
    if (r.isCurrent || r.isPrevious) protectedDirs.add(r.dirName);
  }

  for (const r of installed) {
    if (protectedDirs.has(r.dirName)) continue;
    try {
      fs.rmSync(r.path, { recursive: true, force: true });
      removed += 1;
    } catch {
      // ignore
    }
  }
  return removed;
}
