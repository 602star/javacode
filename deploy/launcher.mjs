// 随镜像发布，独立于待验证的 Next.js 程序。每个 runtime 卷仅允许一个实例。
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const root = path.resolve(process.env.APP_RUNTIME_DIR || "/data/runtime");
const bootstrap = process.env.APP_BOOTSTRAP_DIR || "/app/bootstrap";
const releases = path.join(root, "releases");
const statePath = path.join(root, "update-state.json");
const lockPath = path.join(root, "update.lock");
const bootstrapMarkerPath = path.join(root, ".bootstrap-version");
const covers = path.resolve(process.env.APP_STORAGE_DIR || "/data/storage", "covers");
const versionPattern = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;
const semverRe = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));

function compareSemver(a, b) {
  const ma = semverRe.exec(String(a || "").trim());
  const mb = semverRe.exec(String(b || "").trim());
  if (!ma || !mb) return 0;
  for (let i = 1; i <= 3; i++) {
    const diff = Number(ma[i]) - Number(mb[i]);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  const pa = ma[4] ? ma[4].split(".") : [];
  const pb = mb[4] ? mb[4].split(".") : [];
  if (pa.length === 0 && pb.length > 0) return 1;
  if (pa.length > 0 && pb.length === 0) return -1;
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    const na = /^\d+$/.test(pa[i]) ? Number(pa[i]) : null;
    const nb = /^\d+$/.test(pb[i]) ? Number(pb[i]) : null;
    if (na !== null && nb !== null && na !== nb) return na > nb ? 1 : -1;
    if (na !== null && nb === null) return -1;
    if (na === null && nb !== null) return 1;
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function installBootstrap(version) {
  const dir = releaseDir(version);
  if (!installed(version)) {
    const tmp = fs.mkdtempSync(path.join(root, "tmp", "bootstrap-"));
    fs.cpSync(bootstrap, tmp, { recursive: true, verbatimSymlinks: true });
    if (fs.existsSync(dir)) fs.renameSync(dir, tmp + ".incomplete");
    fs.renameSync(tmp, dir);
  }
}

fs.mkdirSync(releases, { recursive: true });
fs.mkdirSync(path.join(root, "tmp"), { recursive: true });
fs.mkdirSync(covers, { recursive: true });

function releaseDir(version) {
  if (!versionPattern.test(version)) throw new Error("无效版本号");
  return path.join(releases, "v" + version);
}

function installed(version) {
  try {
    const dir = releaseDir(version);
    return fs.lstatSync(dir).isDirectory() && fs.lstatSync(path.join(dir, "server.js")).isFile()
      && readJson(path.join(dir, "release-meta.json")).version === version;
  } catch {
    return false;
  }
}

function linkedVersion(name) {
  try {
    const link = fs.readlinkSync(path.join(root, name));
    const version = link.replace(/^releases\/v/, "");
    if (link === "releases/v" + version && installed(version)) return version;
  } catch {
    // 首次安装或指针失效
  }
  return null;
}

function point(name, version) {
  if (!installed(version)) throw new Error("版本目录或元数据不完整");
  const dest = path.join(root, name);
  fs.rmSync(dest + ".next", { force: true });
  fs.symlinkSync("releases/v" + version, dest + ".next");
  fs.renameSync(dest + ".next", dest);
}

function readBootstrapMarker() {
  try {
    return fs.readFileSync(bootstrapMarkerPath, "utf8").trim() || null;
  } catch {
    return null;
  }
}

function writeBootstrapMarker(version) {
  fs.writeFileSync(bootstrapMarkerPath + ".tmp", version + "\n", { flush: true });
  fs.renameSync(bootstrapMarkerPath + ".tmp", bootstrapMarkerPath);
}

function initialize() {
  const previous = linkedVersion("previous");
  if (previous) {
    point("current", previous);
    return previous;
  }
  const version = readJson(path.join(bootstrap, "release-meta.json")).version;
  installBootstrap(version);
  point("current", version);
  writeBootstrapMarker(version);
  return version;
}

function syncNewerBootstrap(active) {
  try {
    const imageVersion = readJson(path.join(bootstrap, "release-meta.json")).version;
    const lastSynced = readBootstrapMarker();
    if (imageVersion && imageVersion !== lastSynced && compareSemver(imageVersion, active) > 0) {
      installBootstrap(imageVersion);
      point("previous", active);
      point("current", imageVersion);
      writeBootstrapMarker(imageVersion);
      console.log("[launcher] 检测到新镜像版本 v" + imageVersion + " (> v" + active + ")，已自动切换运行目录");
      return imageVersion;
    }
  } catch (err) {
    console.warn("[launcher] 检查镜像版本失败，继续使用当前版本 v" + active, err);
  }
  return active;
}

// 兼容旧版上传路径，只迁移上传器生成的图片，保留原文件和已有持久化数据。
function migrateCovers(version) {
  const legacy = path.join(releaseDir(version), "public", "covers");
  if (!fs.existsSync(legacy)) return;
  for (const file of fs.readdirSync(legacy, { withFileTypes: true })) {
    if (!file.isFile() || !/^\d+-[a-f0-9]{8}\.(png|jpg|webp|gif|avif|mp4|webm|mov|m4v)$/.test(file.name)) continue;
    const dest = path.join(covers, file.name);
    if (fs.existsSync(dest)) continue;
    fs.copyFileSync(path.join(legacy, file.name), dest + ".tmp");
    fs.renameSync(dest + ".tmp", dest);
  }
}

function record(state, phase, message, error = null) {
  const now = new Date().toISOString();
  const done = phase === "completed" || phase === "failed";
  const next = {
    ...state, phase, message, error, updatedAt: now, finishedAt: done ? now : null,
    progress: phase === "completed" ? 100 : Math.min(98, state.progress),
    logs: [...state.logs.slice(-40), { at: now, msg: error || message }],
  };
  fs.writeFileSync(statePath + ".tmp", JSON.stringify(next), { flush: true });
  fs.renameSync(statePath + ".tmp", statePath);
  if (done) fs.rmSync(lockPath, { force: true });
  console.log("[launcher]", message, error || "");
  return next;
}

let child;
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    child?.kill(signal);
  });
}

function start(version) {
  console.log("[launcher] 启动 v" + version);
  child = spawn(process.execPath, ["server.js"], {
    cwd: releaseDir(version),
    stdio: "inherit",
    env: { ...process.env, APP_RUNTIME_DIR: root, APP_LAUNCHER: "1" },
  });
  return new Promise(resolve => {
    child.once("error", () => resolve(1));
    child.once("exit", code => resolve(code ?? 1));
  });
}

async function probe(version, candidate) {
  const base = "http://127.0.0.1:" + (process.env.PORT || "3789");
  const deadline = Date.now() + 60_000;
  let passed = 0;
  while (!stopping && candidate.exitCode === null && !candidate.signalCode && Date.now() < deadline) {
    try {
      const [health, info] = await Promise.all(["readyz", "version"].map(async endpoint => {
        const res = await fetch(base + "/api/" + endpoint, {
          signal: AbortSignal.timeout(2500), redirect: "error",
        });
        if (!res.ok) throw new Error();
        return res.json();
      }));
      if (info.version !== version) return false;
      if (health.status !== "ready") throw new Error();
      if (++passed >= 2) return candidate.exitCode === null && !candidate.signalCode;
    } catch {
      passed = 0;
    }
    await sleep(750);
  }
  return false;
}

function prune(keep) {
  const protectedVersions = new Set([linkedVersion("current"), linkedVersion("previous")]);
  const versions = fs.readdirSync(releases).filter(name => name.startsWith("v"))
    .map(name => name.slice(1)).filter(installed)
    .sort((a, b) => fs.statSync(releaseDir(b)).mtimeMs - fs.statSync(releaseDir(a)).mtimeMs);
  for (const version of versions) {
    if (protectedVersions.size >= keep) break;
    protectedVersions.add(version);
  }
  for (const version of versions) {
    if (!protectedVersions.has(version)) fs.rmSync(releaseDir(version), { recursive: true });
  }
}

async function main() {
  const active = linkedVersion("current") || initialize();
  migrateCovers(active);
  let state;
  if (fs.existsSync(statePath)) {
    try {
      state = readJson(statePath);
      if (!Array.isArray(state.logs)) throw new Error("无效任务状态");
    } catch {
      fs.renameSync(statePath, statePath + ".invalid-" + Date.now());
      console.warn("[launcher] 任务记录损坏，已隔离并保留当前版本");
      state = null;
    }
  }
  if (!state || ["idle", "completed", "failed"].includes(state.phase)) {
    fs.rmSync(lockPath, { force: true });
    const nextActive = syncNewerBootstrap(active);
    if (nextActive !== active) migrateCovers(nextActive);
    return start(nextActive);
  }

  // 在新进程探活通过前保留 current。若探活中被断电或杀死，下一次启动直接恢复原版本。
  const { fromVersion: from, targetVersion: target } = state;
  const fallback = installed(from) ? from : active;
  if (state.phase !== "restarting" || !installed(target) || ![from, target].includes(active)) {
    if (state.phase === "probing" && active !== fallback) point("current", fallback);
    record(state, "failed", "任务中断", "上次操作未完成或目标版本不可用，已取消切换");
    return start(linkedVersion("current"));
  }

  const pending = record(state, "probing", "正在验证数据库就绪状态和实际运行版本");
  const exited = start(target);
  const ready = await Promise.race([probe(target, child), exited.then(() => false)]);
  if (stopping) return exited;
  if (!ready) {
    child.kill("SIGKILL");
    await exited;
    if (fallback !== active) point("current", fallback);
    record(pending, "failed", "启动验证失败", "目标版本启动失败、超时或版本不符，重新启动 v" + fallback);
    return start(fallback);
  }

  if (from !== target) {
    point("previous", fallback);
    point("current", target);
  }
  if (state.action === "apply") {
    try { prune(Math.max(2, Number(state.keepReleases) || 3)); }
    catch (err) { console.warn("[launcher] 清理旧版本失败", err); }
  }
  record(pending, "completed", "服务已就绪，当前运行 v" + target);
  return exited;
}

try {
  process.exitCode = await main();
} catch (err) {
  child?.kill("SIGKILL");
  console.error("[launcher] 启动失败", err);
  process.exitCode = 1;
}
