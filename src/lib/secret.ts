import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

/**
 * 会话 / 下载凭证的签名密钥（后台会话与前台用户会话共用）。
 *
 * 生产环境应通过 ADMIN_SESSION_SECRET 提供稳定密钥。
 *
 * 未配置时**不能**让每个模块各自生成一个随机密钥：
 * Next 会把同一份代码打进多个 chunk，每个 chunk 都是独立的模块实例，
 * 各自持有一份随机值，于是「登录接口签发的 token」与「后台布局校验用的密钥」
 * 不一致 —— 表现为登录接口返回成功、却立刻被弹回登录页。
 * 因此这里改为在 data/ 下落盘一份随机密钥，让同机所有 chunk / 进程共用。
 */

const DEV_FALLBACK_SECRET = "dev-only-insecure-secret-do-not-use-in-production";
const SECRET_FILE = path.join(
  process.env.APP_DATA_DIR
    ? path.resolve(process.env.APP_DATA_DIR)
    : path.join(process.cwd(), "data"),
  ".session-secret"
);

let cached: string | null = null;

function readSecretFile(): string | null {
  try {
    const v = fs.readFileSync(SECRET_FILE, "utf8").trim();
    return v || null;
  } catch {
    return null;
  }
}

// 并发安全：用 wx 独占创建，抢输的一方直接读取已存在的文件
function readOrCreateSecretFile(): string | null {
  const existing = readSecretFile();
  if (existing) return existing;

  try {
    fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
    const value = randomBytes(32).toString("hex");
    fs.writeFileSync(SECRET_FILE, value, { encoding: "utf8", flag: "wx", mode: 0o600 });
    return value;
  } catch {
    // EEXIST 或其他写入失败：回读一次，仍失败则返回 null
    return readSecretFile();
  }
}

export function getSessionSecret(): string {
  if (cached) return cached;

  const env = process.env.ADMIN_SESSION_SECRET?.trim();
  if (env) {
    cached = env;
    return cached;
  }

  if (process.env.NODE_ENV === "production") {
    const fileSecret = readOrCreateSecretFile();
    if (fileSecret) {
      cached = fileSecret;
      console.warn(
        "[security] 未设置 ADMIN_SESSION_SECRET，已使用 data/.session-secret 中的密钥；" +
          "删除该文件会导致所有登录会话与下载凭证失效。建议在部署环境显式设置该变量。"
      );
      return cached;
    }

    // 兜底：连文件都写不了（如只读文件系统），只能用进程内随机密钥
    cached = randomBytes(32).toString("hex");
    console.warn(
      "[security] 未设置 ADMIN_SESSION_SECRET 且无法写入 data/.session-secret，" +
        "已生成临时随机密钥；服务重启后所有登录会话与下载凭证将失效。"
    );
    return cached;
  }

  // 开发环境用固定值，方便调试与热重载
  cached = DEV_FALLBACK_SECRET;
  return cached;
}
