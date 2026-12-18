import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { getDb } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { getSetting } from "@/lib/settings";
import { isAllowedDownloadUrl } from "./crypto";
import type {
  ReleaseAsset,
  ReleaseChannel,
  ReleaseMetadata,
  UpdateProvider,
} from "./types";

/**
 * GitHub 私有仓库 Releases 适配器（设计基线 9 / 10.3）。
 *
 * 凭据读取优先级（绝不写入镜像或前端）：
 * 1. RELEASE_TOKEN_FILE（Docker Compose file-based secret，如 /run/secrets/release_read_token）
 * 2. RELEASE_TOKEN 环境变量
 * 3. 数据库加密存储（site_settings.update_release_token_enc，AES-256-GCM 加密，后台 /admin/updates 配置）
 *
 * 下载私有 Release 资产时：
 * - 第一步带 Authorization 请求 api.github.com 的 asset endpoint（Accept: application/octet-stream），使用 redirect: 'manual'；
 * - 拿到 302 Location（通常指向 objects.githubusercontent.com 预签名短期 URL）后校验域名白名单，
 *   再发起**不带 Authorization 头**的第二步流式下载，防止 Token 泄露给第三方对象存储，同时限制文件体积上限。
 */

const DB_RELEASE_TOKEN_KEY = "update_release_token_enc";

function readTokenFile(): string | null {
  const tokenFile = process.env.RELEASE_TOKEN_FILE?.trim();
  if (tokenFile && fs.existsSync(tokenFile)) {
    try {
      const content = fs.readFileSync(tokenFile, "utf8").trim();
      if (content) return content;
    } catch {
      // ignore
    }
  }
  return null;
}

export function readDbReleaseToken(): string | null {
  try {
    const row = getDb()
      .prepare("SELECT value FROM site_settings WHERE key = ?")
      .get(DB_RELEASE_TOKEN_KEY) as { value: string | null } | undefined;
    if (!row?.value) return null;
    const plain = decryptSecret(row.value)?.trim();
    return plain || null;
  } catch {
    return null;
  }
}

export function saveDbReleaseToken(token: string | null): void {
  const db = getDb();
  const clean = token?.trim() ?? "";
  if (!clean) {
    db.prepare("DELETE FROM site_settings WHERE key = ?").run(DB_RELEASE_TOKEN_KEY);
    return;
  }
  const encrypted = encryptSecret(clean);
  db.prepare(
    `INSERT INTO site_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(DB_RELEASE_TOKEN_KEY, encrypted);
}

export function readReleaseToken(): string | null {
  const envToken = readTokenFile() || process.env.RELEASE_TOKEN?.trim();
  if (envToken) return envToken;
  return readDbReleaseToken();
}

export function getUpdateRepo(): string {
  return (process.env.UPDATE_REPO || getSetting("update_repo") || "").trim();
}

export function getUpdateChannel(): ReleaseChannel {
  const ch = (process.env.UPDATE_CHANNEL || getSetting("update_channel") || "stable").trim();
  return ch === "beta" ? "beta" : "stable";
}

export function getProviderConfigStatus(): {
  provider: string;
  repo: string;
  repoFromEnv: boolean;
  channel: ReleaseChannel;
  channelFromEnv: boolean;
  tokenConfigured: boolean;
  tokenSource: "secret_file" | "env" | "db" | "none";
  dbTokenConfigured: boolean;
} {
  const hasFile = Boolean(readTokenFile());
  const hasEnv = Boolean(process.env.RELEASE_TOKEN?.trim());
  const hasDb = Boolean(readDbReleaseToken());
  return {
    provider: "github",
    repo: getUpdateRepo(),
    repoFromEnv: Boolean(process.env.UPDATE_REPO?.trim()),
    channel: getUpdateChannel(),
    channelFromEnv: Boolean(process.env.UPDATE_CHANNEL?.trim()),
    tokenConfigured: hasFile || hasEnv || hasDb,
    tokenSource: hasFile ? "secret_file" : hasEnv ? "env" : hasDb ? "db" : "none",
    dbTokenConfigured: hasDb,
  };
}

type GhReleaseRaw = {
  tag_name: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: Array<{
    name: string;
    size: number;
    url: string;
    browser_download_url: string;
  }>;
};

function mapRelease(raw: GhReleaseRaw): ReleaseMetadata {
  return {
    tagName: raw.tag_name,
    version: raw.tag_name.replace(/^v/i, ""),
    name: raw.name || raw.tag_name,
    body: raw.body || "",
    prerelease: Boolean(raw.prerelease),
    publishedAt: raw.published_at ?? null,
    htmlUrl: raw.html_url ?? null,
    assets: (raw.assets ?? []).map((a) => ({
      name: a.name,
      size: a.size,
      apiUrl: a.url,
      browserDownloadUrl: a.browser_download_url,
    })),
  };
}

export class GitHubReleaseProvider implements UpdateProvider {
  public readonly name = "github";
  private readonly repo: string;
  private readonly token: string | null;

  constructor(repo?: string, token?: string | null) {
    this.repo = (repo ?? getUpdateRepo()).trim();
    this.token = token !== undefined ? token : readReleaseToken();
  }

  private assertRepo(): void {
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(this.repo)) {
      throw new Error("未配置有效的更新源仓库（格式应为 owner/repo）");
    }
  }

  private authHeaders(accept = "application/vnd.github+json"): Record<string, string> {
    const h: Record<string, string> = {
      Accept: accept,
      "User-Agent": "codenice-updater/2.0",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (this.token) {
      h.Authorization = `Bearer ${this.token}`;
    }
    return h;
  }

  public async getLatestRelease(channel: ReleaseChannel): Promise<ReleaseMetadata | null> {
    this.assertRepo();
    const url =
      channel === "stable"
        ? `https://api.github.com/repos/${this.repo}/releases/latest`
        : `https://api.github.com/repos/${this.repo}/releases?per_page=10`;

    const res = await fetch(url, {
      headers: this.authHeaders(),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    if (res.status === 404) return null;
    if (res.status === 401 || res.status === 403) {
      throw new Error(`GitHub 认证或权限不足 (HTTP ${res.status})，请检查 Release 只读 Token`);
    }
    if (!res.ok) {
      throw new Error(`查询 GitHub Release 失败 (HTTP ${res.status})`);
    }

    if (channel === "stable") {
      const data = (await res.json()) as GhReleaseRaw;
      return mapRelease(data);
    }

    const list = (await res.json()) as GhReleaseRaw[];
    const candidate = list.find((r) => !r.draft);
    return candidate ? mapRelease(candidate) : null;
  }

  public async getRelease(version: string): Promise<ReleaseMetadata | null> {
    this.assertRepo();
    const tag = version.startsWith("v") ? version : `v${version}`;
    const url = `https://api.github.com/repos/${this.repo}/releases/tags/${encodeURIComponent(tag)}`;

    const res = await fetch(url, {
      headers: this.authHeaders(),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`获取 Release ${tag} 失败 (HTTP ${res.status})`);
    }
    return mapRelease((await res.json()) as GhReleaseRaw);
  }

  public async downloadAsset(
    asset: ReleaseAsset,
    destination: string,
    maxBytes: number
  ): Promise<void> {
    if (asset.size > maxBytes) {
      throw new Error(`资产 ${asset.name} 体积 (${asset.size}) 超出允许上限 (${maxBytes})`);
    }
    this.assertRepo();
    const api = new URL(asset.apiUrl);
    const prefix = `/repos/${this.repo}/releases/assets/`.toLowerCase();
    if (api.origin !== "https://api.github.com" || api.username || api.password ||
        !api.pathname.toLowerCase().startsWith(prefix) || !/^\d+$/.test(api.pathname.slice(prefix.length))) {
      throw new Error("拒绝向非目标仓库的资产接口发送凭据");
    }

    // 第一步：向 GitHub API 请求资产，手动处理 302 避免泄露 Authorization
    let res = await fetch(asset.apiUrl, {
      headers: this.authHeaders("application/octet-stream"),
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc || !isAllowedDownloadUrl(loc)) {
        throw new Error("下载重定向目标不在可信域名白名单内，已按 SSRF 策略拦截");
      }
      res = await fetch(loc, {
        headers: { "User-Agent": "codenice-updater/2.0" },
        redirect: "manual",
        signal: AbortSignal.timeout(180_000),
      });
    }

    if (!res.ok || !res.body) {
      throw new Error(`下载资产 ${asset.name} 失败 (HTTP ${res.status})`);
    }

    const contentLen = Number(res.headers.get("content-length") || 0);
    if (contentLen > maxBytes) {
      throw new Error(`下载响应体大小 (${contentLen}) 超出允许上限`);
    }

    let downloaded = 0;
    const webStream = res.body;
    const nodeReadable = Readable.fromWeb(webStream as unknown as import("node:stream/web").ReadableStream);
    nodeReadable.on("data", (chunk: Buffer) => {
      downloaded += chunk.length;
      if (downloaded > maxBytes) {
        nodeReadable.destroy(new Error("下载流体积超过安全上限，已中止"));
      }
    });

    const writer = fs.createWriteStream(destination);
    await pipeline(nodeReadable, writer);
    if (downloaded !== asset.size) throw new Error("实际下载长度与发布信息不符");
  }
}

export function createUpdateProvider(): UpdateProvider {
  return new GitHubReleaseProvider();
}
