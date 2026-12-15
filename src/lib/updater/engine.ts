import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { getDb, getDbPaths } from "@/lib/db";
import { getNumberSetting } from "@/lib/settings";
import { logger } from "@/lib/observability/logger";
import { httpMetrics } from "@/lib/observability/http-metrics";
import { logSink } from "@/lib/observability/log-sink";
import { getRuntimeVersion } from "./version";
import { compareSemVer, isValidSemVer } from "./semver";
import {
  computeFileSha256,
  getTrustedPublicKeys,
  verifyManifestSignature,
} from "./crypto";
import {
  createUpdateProvider,
  getProviderConfigStatus,
  getUpdateChannel,
} from "./provider";
import {
  acquireUpdateLock,
  ensureRuntimeLayout,
  getRuntimePaths,
  listInstalledReleases,
  readUpdateState,
  releaseUpdateLock,
  writeUpdateState,
} from "./state";
import { safeExtractTarGz } from "./extractor";
import type { ReleaseManifest, UpdateTaskState } from "./types";

const LAUNCHER_REQUIRED = "请先通过带健康检查启动器的 Docker 镜像部署，当前仅支持检查版本";
function managed() {
  return process.env.APP_LAUNCHER === "1" && Boolean(process.env.APP_RUNTIME_DIR);
}

const MAX_MANIFEST_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_PACKAGE_BYTES = 512 * 1024 * 1024; // 512 MiB

export type UpdateCheckResult = {
  currentVersion: string;
  platformKey: string;
  channel: string;
  latestVersion: string | null;
  releaseName: string | null;
  releaseNotes: string;
  publishedAt: string | null;
  hasUpdate: boolean;
  canAutoUpdate: boolean;
  manualReason: string | null;
  assetName: string | null;
  assetSize: number | null;
  checkedAt: string;
};

/** 供后台检查是否有新版本（设计基线 6.1） */
export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const current = getRuntimeVersion();
  const channel = getUpdateChannel();
  const provider = createUpdateProvider();
  const latest = await provider.getLatestRelease(channel);

  if (!latest) {
    return {
      currentVersion: current.version,
      platformKey: current.platformKey,
      channel,
      latestVersion: null,
      releaseName: null,
      releaseNotes: "",
      publishedAt: null,
      hasUpdate: false,
      canAutoUpdate: false,
      manualReason: "未找到任何已发布的 Release",
      assetName: null,
      assetSize: null,
      checkedAt: new Date().toISOString(),
    };
  }

  if (!isValidSemVer(latest.version)) {
    return {
      currentVersion: current.version,
      platformKey: current.platformKey,
      channel,
      latestVersion: latest.version,
      releaseName: latest.name,
      releaseNotes: latest.body,
      publishedAt: latest.publishedAt,
      hasUpdate: false,
      canAutoUpdate: false,
      manualReason: `远程版本号 ${latest.tagName} 不符合 SemVer 规范`,
      assetName: null,
      assetSize: null,
      checkedAt: new Date().toISOString(),
    };
  }

  const hasUpdate = compareSemVer(latest.version, current.version) > 0;
  const manifestAsset = latest.assets.find((a) => a.name === "manifest.json");
  const sigAsset = latest.assets.find((a) => a.name === "manifest.json.sig");
  const pkgAsset = latest.assets.find(
    (a) =>
      a.name.endsWith(".tar.gz") &&
      (a.name.includes(current.platformKey) || a.name.includes(current.platformKey.replace("-", "_")))
  );

  let manualReason: string | null = null;
  if (!managed()) {
    manualReason = LAUNCHER_REQUIRED;
  } else if (channel === "stable" && (latest.prerelease || latest.version.includes("-"))) {
    manualReason = "稳定渠道不能安装预发布版本";
  } else if (!manifestAsset || !sigAsset) {
    manualReason = "该 Release 缺少 manifest.json 或 manifest.json.sig 签名文件";
  } else if (!pkgAsset) {
    manualReason = `该 Release 未提供当前平台 (${current.platformKey}) 的安装包`;
  } else if (getTrustedPublicKeys().length === 0) {
    manualReason = "服务端尚未配置签名公钥 (UPDATE_SIGNING_PUBLIC_KEYS)";
  } else {
    const layout = ensureRuntimeLayout();
    if (!layout.writable) {
      manualReason = "持久化运行目录不可写";
    }
  }

  return {
    currentVersion: current.version,
    platformKey: current.platformKey,
    channel,
    latestVersion: latest.version,
    releaseName: latest.name,
    releaseNotes: latest.body,
    publishedAt: latest.publishedAt,
    hasUpdate,
    canAutoUpdate: hasUpdate && manualReason === null,
    manualReason,
    assetName: pkgAsset?.name ?? null,
    assetSize: pkgAsset?.size ?? null,
    checkedAt: new Date().toISOString(),
  };
}

function updateProgress(
  state: UpdateTaskState,
  patch: Partial<Pick<UpdateTaskState, "phase" | "progress" | "message" | "error" | "finishedAt">>,
  logLine?: string
): UpdateTaskState {
  const now = new Date().toISOString();
  const next: UpdateTaskState = {
    ...state,
    ...patch,
    updatedAt: now,
    logs: logLine
      ? [...state.logs.slice(-40), { at: now, msg: logLine }]
      : state.logs,
  };
  writeUpdateState(next);
  return next;
}

/** 优雅刷盘后退出主进程，交由 Docker restart: unless-stopped 重启加载新版本 */
function scheduleProcessExit(delayMs = 1500): void {
  const timer = setTimeout(() => {
    try {
      httpMetrics.flush();
      logSink.shutdown();
    } catch {
      // ignore
    }
    process.exit(0);
  }, delayMs);
  if (typeof timer.unref === "function") timer.unref();
}

type TaskResult = { ok: true; taskId: string; targetVersion: string | null } | { ok: false; error: string };

function beginTask(action: NonNullable<UpdateTaskState["action"]>, actor: string, targetVersion: string | null): TaskResult {
  if (!managed()) return { ok: false, error: LAUNCHER_REQUIRED };
  if (!ensureRuntimeLayout().writable) return { ok: false, error: "运行时目录不可写" };
  const current = getRuntimeVersion();
  const taskId = `${action}_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
  const lock = acquireUpdateLock(taskId);
  if (!lock.ok) return lock;

  const now = new Date().toISOString();
  const state: UpdateTaskState = {
    taskId, action, actor, targetVersion, fromVersion: current.version,
    phase: action === "apply" ? "checking" : "restarting",
    progress: action === "apply" ? 5 : 95,
    message: action === "apply" ? "正在初始化更新任务" : "等待启动器重启并验证服务",
    error: null, startedAt: now, updatedAt: now, finishedAt: null,
    logs: [{ at: now, msg: `管理员 ${actor} 启动任务 ${taskId}` }],
  };
  try {
    writeUpdateState(state);
  } catch {
    releaseUpdateLock();
    return { ok: false, error: "任务状态保存失败，请检查磁盘空间和权限" };
  }
  if (action === "apply") {
    void runApplyPipeline(state, targetVersion ?? undefined).catch(() => {
      logger.error("更新任务状态写入失败", { component: "updater" });
    });
  } else {
    scheduleProcessExit();
  }
  return { ok: true, taskId, targetVersion };
}

export function startApplyUpdate(opts: { targetVersion?: string; actor: string }): TaskResult {
  const target = opts.targetVersion?.trim().replace(/^v/i, "") ?? null;
  if (target !== null && !isValidSemVer(target)) return { ok: false, error: "目标版本号无效" };
  if (!getTrustedPublicKeys().length) return { ok: false, error: "未配置更新签名公钥" };
  return beginTask("apply", opts.actor, target);
}

export function startRestart(actor: string) {
  return beginTask("restart", actor, getRuntimeVersion().version);
}

export function rollbackToVersion(opts: { version: string; actor: string }): TaskResult {
  const version = opts.version.replace(/^v/i, "").trim();
  const target = listInstalledReleases().find(r => r.version === version);
  if (!target?.hasServerEntry || target.isCurrent) {
    return { ok: false, error: "请选择其他已安装且入口有效的版本" };
  }
  return beginTask("rollback", opts.actor, version);
}

async function backupDatabase(taskId: string) {
  const dir = path.join(getDbPaths().dataDir, "backups");
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  const name = `before-${taskId}.db`;
  const dest = path.join(dir, name);
  try {
    await getDb().backup(dest + ".partial");
    fs.renameSync(dest + ".partial", dest);
  } catch {
    fs.rmSync(dest + ".partial", { force: true });
    throw new Error("SQLite 在线备份失败，已取消更新");
  }
  return name;
}

async function runApplyPipeline(
  initial: UpdateTaskState,
  requestedVersion?: string
): Promise<void> {
  let st = initial;
  const { tmpDir, releasesDir } = getRuntimePaths();
  const workDir = path.join(tmpDir, st.taskId || `work-${Date.now()}`);

  try {
    fs.mkdirSync(workDir, { recursive: true });
    const current = getRuntimeVersion();
    const provider = createUpdateProvider();
    const channel = getUpdateChannel();

    st = updateProgress(st, { phase: "checking", progress: 10, message: "正在获取 Release 元数据..." }, "连接更新源获取 Release 信息");
    const release = requestedVersion
      ? await provider.getRelease(requestedVersion)
      : await provider.getLatestRelease(channel);

    if (!release) {
      throw new Error("未找到目标 Release 版本");
    }
    if (!isValidSemVer(release.version)) {
      throw new Error(`目标版本 ${release.tagName} 不符合 SemVer 规范`);
    }
    if (requestedVersion && requestedVersion !== release.version) {
      throw new Error("Release 版本与管理员确认的版本不一致");
    }
    if (channel === "stable" && (release.prerelease || release.version.includes("-"))) {
      throw new Error("稳定渠道禁止安装预发布版本");
    }
    if (compareSemVer(release.version, current.version) <= 0) {
      throw new Error(`目标版本 v${release.version} 不高于当前版本 v${current.version}（禁止自动降级，请使用回滚）`);
    }

    st.targetVersion = release.version;
    const manifestAsset = release.assets.find((a) => a.name === "manifest.json");
    const sigAsset = release.assets.find((a) => a.name === "manifest.json.sig");
    if (!manifestAsset || !sigAsset) {
      throw new Error("Release 缺少 manifest.json 或 manifest.json.sig");
    }

    // 1. 下载 manifest 与签名
    st = updateProgress(st, { phase: "downloading", progress: 20, message: "正在下载发布清单与数字签名..." }, `目标版本 v${release.version}，下载 manifest.json`);
    const manifestPath = path.join(workDir, "manifest.json");
    const sigPath = path.join(workDir, "manifest.json.sig");
    await provider.downloadAsset(manifestAsset, manifestPath, MAX_MANIFEST_BYTES);
    await provider.downloadAsset(sigAsset, sigPath, 64 * 1024);

    // 2. Ed25519 验签
    st = updateProgress(st, { phase: "verifying", progress: 30, message: "正在校验 Manifest 数字签名..." }, "执行 Ed25519 签名验证");
    const manifestBytes = fs.readFileSync(manifestPath);
    const sigText = fs.readFileSync(sigPath, "utf8");
    const sigRes = verifyManifestSignature(manifestBytes, sigText);
    if (!sigRes.ok) {
      throw new Error(sigRes.error || "签名验证失败");
    }

    const manifest = JSON.parse(manifestBytes.toString("utf8")) as ReleaseManifest;
    if (manifest.channel !== "stable" && !(channel === "beta" && manifest.channel === "beta")) {
      throw new Error("签名清单的发布渠道与当前配置不兼容");
    }
    if (manifest.schemaVersion !== 1) {
      throw new Error(`不支持的 Manifest schemaVersion: ${manifest.schemaVersion}`);
    }
    if (manifest.version.replace(/^v/i, "") !== release.version) {
      throw new Error(`Manifest 版本 (${manifest.version}) 与 Release Tag (${release.version}) 不一致`);
    }
    if (
      !isValidSemVer(manifest.minUpdaterVersion) ||
      compareSemVer(current.updaterVersion, manifest.minUpdaterVersion) < 0
    ) {
      throw new Error(`当前更新器版本 (${current.updaterVersion}) 低于要求 (${manifest.minUpdaterVersion})，请先更新镜像`);
    }

    if (manifest.nodeModulesAbi && manifest.nodeModulesAbi !== process.versions.modules) {
      throw new Error("原生依赖与当前 Node.js ABI 不兼容，需先升级运行镜像");
    }
    const expectedAsset = manifest.assets?.[current.platformKey];
    if (!expectedAsset) {
      throw new Error(`Manifest 中缺少当前平台 (${current.platformKey}) 的资产定义`);
    }
    if (!/^[a-zA-Z0-9_.+-]+\.tar\.gz$/.test(expectedAsset.name) ||
        !Number.isSafeInteger(expectedAsset.size) || expectedAsset.size <= 0 ||
        !/^[a-f0-9]{64}$/i.test(expectedAsset.sha256)) {
      throw new Error("签名清单中的文件名、长度或摘要无效");
    }
    const remoteAsset = release.assets.find((a) => a.name === expectedAsset.name);
    if (!remoteAsset) {
      throw new Error(`Release 中找不到资产文件 ${expectedAsset.name}`);
    }
    if (remoteAsset.size !== expectedAsset.size) {
      throw new Error(`资产大小不匹配：Release=${remoteAsset.size}, Manifest=${expectedAsset.size}`);
    }

    // 3. 下载安装包
    st = updateProgress(
      st,
      { phase: "downloading", progress: 45, message: `正在下载安装包 ${expectedAsset.name}...` },
      `下载 ${expectedAsset.name} (${(remoteAsset.size / 1048576).toFixed(1)} MB)`
    );
    const archivePath = path.join(workDir, "package.tar.gz");
    await provider.downloadAsset(remoteAsset, archivePath, Math.min(MAX_PACKAGE_BYTES, expectedAsset.size));

    // 4. SHA256 校验
    st = updateProgress(st, { phase: "verifying", progress: 65, message: "正在校验安装包 SHA256..." }, "计算安装包 SHA256 摘要");
    const actualSha = await computeFileSha256(archivePath);
    if (actualSha.toLowerCase() !== expectedAsset.sha256.toLowerCase()) {
      throw new Error(`安装包 SHA256 校验失败：期望 ${expectedAsset.sha256.slice(0, 12)}...，实际 ${actualSha.slice(0, 12)}...`);
    }

    // 5. 安全解压
    st = updateProgress(st, { phase: "extracting", progress: 78, message: "正在安全解压安装包..." }, "校验归档路径并解压到临时目录");
    const extractDir = path.join(workDir, "extracted");
    const appRoot = await safeExtractTarGz(archivePath, extractDir);

    // 写入安装元数据
    fs.writeFileSync(
      path.join(appRoot, "release-meta.json"),
      JSON.stringify(
        {
          version: release.version,
          commit: manifest.commit ?? "release",
          builtAt: manifest.builtAt ?? release.publishedAt,
          installedAt: new Date().toISOString(),
          installedBy: st.actor,
        },
        null,
        2
      ),
      "utf8"
    );

    // 只准备候选目录。切换、验证和清理由独立启动器负责。
    st = updateProgress(st, { phase: "backing_up", progress: 85, message: "正在备份 SQLite 数据库" });
    const backup = await backupDatabase(initial.taskId!);
    st = updateProgress(st, { phase: "switching", progress: 90, message: "正在准备候选版本" }, `已备份数据库：${backup}`);
    const dest = path.join(releasesDir, `v${release.version}`);
    if (fs.existsSync(dest)) {
      // 重新安装失败版本时，先保留原目录直到新目录就位。
      const saved = path.join(workDir, "replaced");
      fs.renameSync(dest, saved);
      try {
        fs.renameSync(appRoot, dest);
      } catch (err) {
        fs.renameSync(saved, dest);
        throw err;
      }
    } else {
      fs.renameSync(appRoot, dest);
    }
    st.keepReleases = getNumberSetting("update_keep_releases", 3);
    updateProgress(st, {
      phase: "restarting", progress: 95, message: "安装包已就位，等待重启验证",
    }, `准备试运行 v${release.version}`);
    scheduleProcessExit();
  } catch (err) {
    const msg = err instanceof Error && !("code" in err) ? err.message : "更新出错，请检查服务器日志";
    try {
      updateProgress(st, {
        phase: "failed", message: "更新失败，保留当前版本", error: msg,
        finishedAt: new Date().toISOString(),
      }, msg);
      logger.error("自更新执行失败", {
        component: "updater", eventType: "updater.failed", error: err,
        extra: { taskId: st.taskId, targetVersion: st.targetVersion },
      });
    } finally {
      releaseUpdateLock();
    }
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // 清理失败不影响任务结果
    }
  }
}

export function getUpdaterOverview() {
  return {
    current: getRuntimeVersion(),
    managed: managed(),
    runtimeWritable: managed() && ensureRuntimeLayout().writable,
    publicKeyCount: getTrustedPublicKeys().length,
    provider: getProviderConfigStatus(),
    installed: managed() ? listInstalledReleases() : [],
    state: readUpdateState(),
  };
}
