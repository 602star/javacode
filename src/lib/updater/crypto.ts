import crypto from "node:crypto";
import fs from "node:fs";

/**
 * 更新供应链安全校验（设计基线 5.2 / 10.2 / 10.4）。
 *
 * - 使用 Ed25519 验证 manifest.json 与 manifest.json.sig；
 * - 支持多公钥列表（UPDATE_SIGNING_PUBLIC_KEYS 环境变量，支持 PEM 或 Base64 编码的 PEM），便于密钥平滑轮换；
 * - 流式计算安装包 SHA256；
 * - 校验下载 URL 仅限 HTTPS 且在可信域名白名单内，防 SSRF。
 */

/**
 * 可选：发布前可将团队的 Ed25519 公钥 PEM 内置到此处（公钥可安全放进镜像，私钥只留在 CI）。
 * 也可通过环境变量 UPDATE_SIGNING_PUBLIC_KEYS（多个公钥用 || 分隔）或 UPDATE_SIGNING_PUBLIC_KEY_FILE 提供。
 */
const BUILTIN_PUBLIC_KEYS_PEM: string[] = [];

function normalizePem(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.includes("BEGIN PUBLIC KEY")) {
    return s.replace(/\\n/g, "\n");
  }
  // 允许传入 base64 编码的 PEM，方便在 CI/Docker env 中单行传递
  try {
    const decoded = Buffer.from(s, "base64").toString("utf8").trim();
    if (decoded.includes("BEGIN PUBLIC KEY")) return decoded;
  } catch {
    // ignore
  }
  return null;
}

export function getTrustedPublicKeys(): string[] {
  const keys: string[] = [...BUILTIN_PUBLIC_KEYS_PEM];

  const keyFile = process.env.UPDATE_SIGNING_PUBLIC_KEY_FILE?.trim();
  if (keyFile && fs.existsSync(keyFile)) {
    try {
      const content = fs.readFileSync(keyFile, "utf8");
      const pem = normalizePem(content);
      if (pem) keys.push(pem);
    } catch {
      // ignore
    }
  }

  const envKeys = process.env.UPDATE_SIGNING_PUBLIC_KEYS?.trim();
  if (envKeys) {
    for (const part of envKeys.split("||")) {
      const pem = normalizePem(part);
      if (pem) keys.push(pem);
    }
  }

  return Array.from(new Set(keys));
}

/**
 * 验证 manifest.json 原文字节的 Ed25519 签名（signatureRaw 为 base64 编码签名）。
 */
export function verifyManifestSignature(
  manifestBytes: Buffer,
  signatureBase64: string
): { ok: boolean; error?: string } {
  const pubKeys = getTrustedPublicKeys();
  if (pubKeys.length === 0) {
    // 若显式设置 ALLOW_UNSIGNED_UPDATES=1（仅限内网调试），跳过验签
    if (process.env.ALLOW_UNSIGNED_UPDATES === "1") {
      return { ok: true };
    }
    return {
      ok: false,
      error:
        "未配置更新签名公钥（UPDATE_SIGNING_PUBLIC_KEYS），拒绝安装未经签名的更新包",
    };
  }

  let sigBuf: Buffer;
  try {
    sigBuf = Buffer.from(signatureBase64.trim(), "base64");
    if (sigBuf.length !== 64) {
      return { ok: false, error: "签名文件格式无效（Ed25519 签名长度应为 64 字节）" };
    }
  } catch {
    return { ok: false, error: "签名文件无法解析为 Base64" };
  }

  for (const pem of pubKeys) {
    try {
      const keyObj = crypto.createPublicKey(pem);
      if (crypto.verify(null, manifestBytes, keyObj, sigBuf)) {
        return { ok: true };
      }
    } catch {
      // 尝试下一个公钥（支持轮换）
    }
  }

  return { ok: false, error: "Manifest 数字签名校验失败：与受信任公钥不匹配" };
}

/** 流式计算文件 SHA256（小写 64 位 hex） */
export async function computeFileSha256(filePath: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

const DEFAULT_ALLOWED_HOSTS = [
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "codeload.github.com",
];

export function isAllowedDownloadUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const extra = (process.env.UPDATE_ALLOWED_HOSTS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const allowed = new Set([...DEFAULT_ALLOWED_HOSTS, ...extra]);
    const host = u.hostname.toLowerCase();
    if (allowed.has(host)) return true;
    // 允许 githubusercontent.com 子域
    if (host.endsWith(".githubusercontent.com")) return true;
    return false;
  } catch {
    return false;
  }
}
