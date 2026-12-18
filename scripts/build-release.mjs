/**
 * 构建自更新 Release 压缩包、生成 manifest.json 并使用 Ed25519 私钥签名（设计基线 5.1 / 5.2）。
 *
 * 用法（需先执行 npm run build）：
 *   APP_VERSION=1.2.0 UPDATE_SIGNING_PRIVATE_KEY=<base64-pem> node scripts/build-release.mjs
 *
 * 产物输出至 dist-release/：
 * - codenice_<version>_<platform>.tar.gz
 * - manifest.json
 * - manifest.json.sig
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = (process.env.APP_VERSION || pkg.version || "0.1.0").replace(/^v/i, "");
if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version)) throw new Error("无效发布版本号");
const channel = version.includes("-") || process.env.UPDATE_CHANNEL === "beta" ? "beta" : "stable";
const commit = (process.env.GITHUB_SHA || process.env.APP_BUILD_COMMIT || "local").slice(0, 12);
const arch = process.arch === "x64" ? "amd64" : process.arch;
const platformKey = `${process.platform}-${arch}`;

const standaloneDir = path.join(root, ".next", "standalone");
const staticDir = path.join(root, ".next", "static");
const publicDir = path.join(root, "public");

if (!fs.existsSync(path.join(standaloneDir, "server.js"))) {
  console.error("✗ 找不到 .next/standalone/server.js，请先运行 npm run build");
  process.exit(1);
}

const outDir = path.join(root, "dist-release");
const stageDir = path.join(outDir, "stage");
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

// 组装可独立运行的发布目录（排除本地 data/storage、源码及 sourcemap）
fs.cpSync(standaloneDir, stageDir, {
  recursive: true,
  verbatimSymlinks: true,
  filter: (src) => {
    const rel = path.relative(standaloneDir, src);
    return !/^(data|storage|runtime|secrets|dist-release|public|tests|scripts|deploy|src|docker-compose(?:\.[^/]+)?\.yml)(\/|$)|^\.env|\.(pem|key|map)$/.test(rel);
  },
});
if (fs.existsSync(staticDir)) {
  fs.cpSync(staticDir, path.join(stageDir, ".next", "static"), { recursive: true });
}
if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, path.join(stageDir, "public"), {
    recursive: true,
    filter: src => !/^covers\/\d+-[a-f0-9]{8}\./.test(path.relative(publicDir, src)),
  });
}

const builtAt = new Date().toISOString();
fs.writeFileSync(
  path.join(stageDir, "release-meta.json"),
  JSON.stringify({ version, commit, builtAt }, null, 2),
  "utf8"
);

const archiveName = `codenice_${version}_${platformKey}.tar.gz`;
const archivePath = path.join(outDir, archiveName);

execFileSync("tar", ["-czf", archivePath, "-C", stageDir, "."]);
fs.rmSync(stageDir, { recursive: true, force: true });

const archiveBuf = fs.readFileSync(archivePath);
const sha256 = crypto.createHash("sha256").update(archiveBuf).digest("hex");

const manifest = {
  schemaVersion: 1,
  version,
  channel,
  nodeModulesAbi: process.versions.modules,
  minUpdaterVersion: "2.0.0",
  builtAt,
  commit,
  assets: {
    [platformKey]: {
      name: archiveName,
      sha256,
      size: archiveBuf.length,
    },
  },
};

const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8");
fs.writeFileSync(path.join(outDir, "manifest.json"), manifestBytes);

// Ed25519 签名
const rawPriv = (process.env.UPDATE_SIGNING_PRIVATE_KEY || "").trim();
if (!rawPriv) {
  throw new Error("缺少 UPDATE_SIGNING_PRIVATE_KEY，拒绝发布未签名版本");
} else {
  const privPem = rawPriv.includes("BEGIN PRIVATE KEY")
    ? rawPriv.replace(/\\n/g, "\n")
    : Buffer.from(rawPriv, "base64").toString("utf8");
  const keyObj = crypto.createPrivateKey(privPem);
  if (keyObj.asymmetricKeyType !== "ed25519") throw new Error("必须使用 Ed25519 私钥");
  const sig = crypto.sign(null, manifestBytes, keyObj).toString("base64");
  if (process.env.GITHUB_ACTIONS === "true") {
    const keys = (process.env.UPDATE_SIGNING_PUBLIC_KEYS || "").split("||");
    if (!keys.some(key => {
      try {
        const pem = Buffer.from(key.trim(), "base64").toString("utf8");
        return crypto.verify(null, manifestBytes, crypto.createPublicKey(pem), Buffer.from(sig, "base64"));
      } catch { return false; }
    })) throw new Error("镜像公钥无法验证发布签名，请检查 UPDATE_SIGNING_PUBLIC_KEYS (Base64 PEM)");
  }
  fs.writeFileSync(path.join(outDir, "manifest.json.sig"), sig + "\n", "utf8");
  console.log("✓ 已生成 Ed25519 数字签名: dist-release/manifest.json.sig");
}

console.log(`✓ 发布包构建完成: dist-release/${archiveName} (${(archiveBuf.length / 1048576).toFixed(2)} MB)`);
console.log(`✓ SHA256: ${sha256}`);
