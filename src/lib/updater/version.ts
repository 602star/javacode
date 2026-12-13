import fs from "node:fs";
import path from "node:path";

/**
 * 当前运行版本与平台信息（供 /api/version、健康检查与自更新对比）。
 */

export type RuntimeVersionInfo = {
  version: string;
  commit: string;
  builtAt: string | null;
  platform: string;
  arch: string;
  platformKey: string;
  nodeVersion: string;
  updaterVersion: string;
};

let cached: RuntimeVersionInfo | null = null;

function mapArch(arch: string): string {
  if (arch === "x64") return "amd64";
  if (arch === "arm64") return "arm64";
  return arch;
}

export function getRuntimeVersion(): RuntimeVersionInfo {
  if (cached) return cached;

  let version = process.env.APP_VERSION?.trim() || "";
  let commit = process.env.APP_BUILD_COMMIT?.trim() || "dev";
  let builtAt: string | null = process.env.APP_BUILD_TIME?.trim() || null;

  // 优先读取当前发布目录里的 release-meta.json（由打包脚本写入）
  try {
    const metaPath = path.join(process.cwd(), "release-meta.json");
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        version?: string;
        commit?: string;
        builtAt?: string;
      };
      if (meta.version) version = meta.version;
      if (meta.commit) commit = meta.commit;
      if (meta.builtAt) builtAt = meta.builtAt;
    }
  } catch {
    // ignore
  }

  // 回退读取 package.json
  if (!version) {
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
      ) as { version?: string };
      version = pkg.version || "0.1.0";
    } catch {
      version = "0.1.0";
    }
  }

  const platform = process.platform;
  const arch = mapArch(process.arch);

  cached = {
    version: version.replace(/^v/i, ""),
    commit,
    builtAt,
    platform,
    arch,
    platformKey: `${platform}-${arch}`,
    nodeVersion: process.version,
    updaterVersion: "2.0.0",
  };
  return cached;
}
