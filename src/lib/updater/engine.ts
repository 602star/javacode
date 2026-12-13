import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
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
  pruneOldReleases,
  readUpdateState,
  releaseUpdateLock,
  switchCurrentRelease,
  writeUpdateState,
} from "./state";
import { safeExtractTarGz } from "./extractor";
import type { ReleaseManifest, UpdateTaskState } from "./types";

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
  if (!manifestAsset || !sigAsset) {
    manualReason = "该 Release 缺少 manifest.json 或 manifest.json.sig 签名文件";
  } else if (!pkgAsset) {
    manualReason = `该 Release 未提供当前平台 (${current.platformKey}) 的安装包`;
  } else if (getTrustedPublicKeys().length === 0 && process.env.ALLOW_UNSIGNED_UPDATES !== "1") {
    manualReason = "服务端尚未配置签名公钥 (UPDATE_SIGNING_PUBLIC_KEYS)";
  } else {
    const layout = ensureRuntimeLayout();
    if (!layout.writable) {
      manualReason = `持久化运行目录不可写: ${layout.error}`;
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
export function scheduleProcessExit(delayMs = 1500): void {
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

/**
 * 异步执行更新安装（设计基线 6.2）：
 * 下载 Manifest/签名 → Ed25519 验签 → 核对版本/平台/大小 → 下载安装包 → SHA256 校验
 * → 安全解压 → 安装至 releases/vX.Y.Z → 原子切换 current → 裁剪旧版本 → 退出重启。
 */
export function startApplyUpdate(opts: {
  targetVersion?: string;
  actor: string;
}): { ok: true; taskId: string } | { ok: false; error: string } {
  const layout = ensureRuntimeLayout();
  if (!layout.writable) {
    return { ok: false, error: `运行时目录不可写: ${layout.error}` };
  }

  const taskId = `upd_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`;
  const lock = acquireUpdateLock(taskId);
  if (!lock.ok) return lock;

  const current = getRuntimeVersion();
  const initialState: UpdateTaskState = {
    taskId,
    action: "apply",
    phase: "checking",
    progress: 5,
    fromVersion: current.version,
    targetVersion: opts.targetVersion?.replace(/^v/i, "") ?? null,
    message: "正在初始化更新任务...",
    error: null,
    actor: opts.actor,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    finishedAt: null,
    logs: [{ at: new Date().toISOString(), msg: `管理员 ${opts.actor} 启动更新任务 (${taskId})` }],
  };
  writeUpdateState(initialState);

  // 异步后台执行，前端通过 /api/admin/updates/status 轮询进度
  void runApplyPipeline(initialState, opts.targetVersion).catch(() => {
    // 错误已在 pipeline 内持久化
  });

  return { ok: true, taskId };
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
    if (manifest.schemaVersion !== 1) {
      throw new Error(`不支持的 Manifest schemaVersion: ${manifest.schemaVersion}`);
    }
    if (manifest.version.replace(/^v/i, "") !== release.version) {
      throw new Error(`Manifest 版本 (${manifest.version}) 与 Release Tag (${release.version}) 不一致`);
    }
    if (
      manifest.minUpdaterVersion &&
      compareSemVer(current.updaterVersion, manifest.minUpdaterVersion) < 0
    ) {
      throw new Error(`当前更新器版本 (${current.updaterVersion}) 低于要求 (${manifest.minUpdaterVersion})，请先更新镜像`);
    }

    const expectedAsset = manifest.assets?.[current.platformKey];
    if (!expectedAsset) {
      throw new Error(`Manifest 中缺少当前平台 (${current.platformKey}) 的资产定义`);
    }
    const remoteAsset = release.assets.find((a) => a.name === expectedAsset.name);
    if (!remoteAsset) {
      throw new Error(`Release 中找不到资产文件 ${expectedAsset.name}`);
    }
    if (expectedAsset.size > 0 && remoteAsset.size !== expectedAsset.size) {
      throw new Error(`资产大小不匹配：Release=${remoteAsset.size}, Manifest=${expectedAsset.size}`);
    }

    // 3. 下载安装包
    st = updateProgress(
      st,
      { phase: "downloading", progress: 45, message: `正在下载安装包 ${expectedAsset.name}...` },
      `下载 ${expectedAsset.name} (${(remoteAsset.size / 1048576).toFixed(1)} MB)`
    );
    const archivePath = path.join(workDir, expectedAsset.name);
    await provider.downloadAsset(remoteAsset, archivePath, MAX_PACKAGE_BYTES);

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

    // 6. 移入持久化 releases/vX.Y.Z 并原子切换 current
    st = updateProgress(st, { phase: "switching", progress: 90, message: "正在原子切换运行版本..." }, `安装到 releases/v${release.version} 并切换 current 软链接`);
    const targetDirName = `v${release.version}`;
    const finalReleaseDir = path.join(releasesDir, targetDirName);
    if (fs.existsSync(finalReleaseDir)) {
      fs.rmSync(finalReleaseDir, { recursive: true, force: true });
    }
    fs.renameSync(appRoot, finalReleaseDir);

    switchCurrentRelease(targetDirName);
    const pruned = pruneOldReleases();

    st = updateProgress(
      st,
      {
        phase: "restarting",
        progress: 100,
        message: `v${release.version} 安装完成，服务即将重启切换...`,
        finishedAt: new Date().toISOString(),
      },
      `版本切换成功（清理旧版本 ${pruned} 个），准备优雅退出由容器管理器重启`
    );

    logger.warn(`自更新切换完成，即将重启至 v${release.version}`, {
      component: "updater",
      eventType: "updater.applied",
      persist: true,
      extra: { taskId: st.taskId, from: current.version, to: release.version, actor: st.actor },
    });

    releaseUpdateLock();
    scheduleProcessExit(1500);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateProgress(
      st,
      {
        phase: "failed",
        message: "更新失败",
        error: msg,
        finishedAt: new Date().toISOString(),
      },
      `错误: ${msg}`
    );
    logger.error("自更新执行失败", {
      component: "updater",
      eventType: "updater.failed",
      error: err,
      extra: { taskId: st.taskId, targetVersion: st.targetVersion },
    });
    releaseUpdateLock();
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

/** 回滚到指定已安装版本（设计基线 7.3） */
export function rollbackToVersion(opts: {
  version: string;
  actor: string;
}): { ok: true; taskId: string; targetVersion: string } | { ok: false; error: string } {
  const cleanVer = opts.version.replace(/^v/i, "").trim();
  const installed = listInstalledReleases();
  const target = installed.find((r) => r.version === cleanVer || r.dirName === opts.version);
  if (!target) {
    return { ok: false, error: `本地未找到已安装版本 ${opts.version}` };
  }
  if (!target.hasServerEntry) {
    return { ok: false, error: `版本 ${target.dirName} 缺少 server.js，无法回滚` };
  }

  const taskId = `rbk_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`;
  const lock = acquireUpdateLock(taskId);
  if (!lock.ok) return lock;

  const current = getRuntimeVersion();
  const now = new Date().toISOString();
  try {
    switchCurrentRelease(target.dirName);
    const state: UpdateTaskState = {
      taskId,
      action: "rollback",
      phase: "restarting",
      progress: 100,
      fromVersion: current.version,
      targetVersion: target.version,
      message: `已回滚至 v${target.version}，服务即将重启...`,
      error: null,
      actor: opts.actor,
      startedAt: now,
      updatedAt: now,
      finishedAt: now,
      logs: [
        { at: now, msg: `管理员 ${opts.actor} 将版本从 v${current.version} 回滚至 v${target.version}` },
      ],
    };
    writeUpdateState(state);

    logger.warn(`版本回滚完成，即将重启至 v${target.version}`, {
      component: "updater",
      eventType: "updater.rollback",
      persist: true,
      extra: { taskId, from: current.version, to: target.version, actor: opts.actor },
    });

    releaseUpdateLock();
    scheduleProcessExit(1500);
    return { ok: true, taskId, targetVersion: target.version };
  } catch (err) {
    releaseUpdateLock();
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 汇总当前版本、已安装列表、任务状态与环境状态 */
export function getUpdaterOverview() {
  const current = getRuntimeVersion();
  const state = readUpdateState();
  const installed = listInstalledReleases();
  const provider = getProviderConfigStatus();
  const layout = ensureRuntimeLayout();

  // 如果重启后实际运行版本已等于上次 restarting 任务的 targetVersion，自动修正为 completed
  let normalizedState: UpdateTaskState = state;
  if (
    state.phase === "restarting" &&
    state.targetVersion &&
    state.targetVersion === current.version
  ) {
    normalizedState = {
      ...state,
      phase: "completed",
      message: `已成功切换并运行在 v${current.version}`,
      updatedAt: new Date().toISOString(),
    };
    writeUpdateState(normalizedState);
  }

  return {
    current,
    runtimeDir: getRuntimePaths().root,
    runtimeWritable: layout.writable,
    runtimeError: layout.error ?? null,
    publicKeyCount: getTrustedPublicKeys().length,
    provider,
    installed,
    state: normalizedState,
  };
}
