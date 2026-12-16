import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";
import { normalizeDeliveryLinks } from "./delivery";
import { getSetting } from "./settings";
import { sendBarkNotification } from "./observability/bark";

export type LinkCheckResult = {
  projectId: string;
  projectTitle: string;
  kind: "delivery" | "demo";
  label: string;
  url: string;
  ok: boolean;
  status: number | null;
  reason: string;
};

const DEAD_TEXT_PATTERNS = [
  /啊哦，你来晚了/,
  /分享的文件已经被取消/,
  /此链接分享内容可能因为涉及侵权/,
  /分享已失效/,
  /链接不存在/,
  /页面不存在/,
  /已被作者删除/,
  /文件已被删除/,
  /该分享已过期/,
];

function isPublicHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h === "127.0.0.1" ||
      h === "::1" ||
      h.endsWith(".local") ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function probeUrl(url: string): Promise<{ ok: boolean; status: number | null; reason: string }> {
  if (!isPublicHttpUrl(url)) {
    return { ok: false, status: null, reason: "非公网 http/https 地址，已跳过" };
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: ac.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; CodeniceLinkChecker/1.0; +https://codenice.local)",
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      },
    });
    if (res.status >= 400) {
      return { ok: false, status: res.status, reason: `HTTP ${res.status}` };
    }
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("text/plain")) {
      const text = (await res.text()).slice(0, 40000);
      for (const re of DEAD_TEXT_PATTERNS) {
        if (re.test(text)) {
          return {
            ok: false,
            status: res.status,
            reason: `页面提示失效（匹配：${re.source}）`,
          };
        }
      }
    }
    return { ok: true, status: res.status, reason: "正常" };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      status: null,
      reason: msg.includes("abort") ? "请求超时（>8s）" : `连接失败：${msg.slice(0, 80)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 巡检所有已发布项目的交付外链与在线演示地址（并发度 5） */
export async function checkAllPublishedProjectLinks(): Promise<{
  total: number;
  failed: LinkCheckResult[];
  results: LinkCheckResult[];
}> {
  const rows = getDb()
    .prepare(
      `SELECT id, title, demo_url, delivery_url, delivery_code, delivery_links
         FROM projects
        WHERE status = 'published'`
    )
    .all() as Array<{
    id: string;
    title: string;
    demo_url: string | null;
    delivery_url: string | null;
    delivery_code: string | null;
    delivery_links: string | null;
  }>;

  const tasks: Array<{
    projectId: string;
    projectTitle: string;
    kind: "delivery" | "demo";
    label: string;
    url: string;
  }> = [];

  for (const r of rows) {
    if (r.demo_url && /^https?:\/\//i.test(r.demo_url.trim())) {
      tasks.push({
        projectId: r.id,
        projectTitle: r.title,
        kind: "demo",
        label: "在线演示",
        url: r.demo_url.trim(),
      });
    }
    const links = normalizeDeliveryLinks(
      r.delivery_links,
      r.delivery_url,
      r.delivery_code
    );
    for (const l of links) {
      tasks.push({
        projectId: r.id,
        projectTitle: r.title,
        kind: "delivery",
        label: l.label,
        url: l.url,
      });
    }
  }

  const results: LinkCheckResult[] = [];
  const CONCURRENCY = 5;
  let cursor = 0;

  async function worker() {
    while (cursor < tasks.length) {
      const idx = cursor++;
      const t = tasks[idx];
      const probe = await probeUrl(t.url);
      results.push({ ...t, ...probe });
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, tasks.length) }, () => worker())
  );

  const failed = results.filter((r) => !r.ok);
  return { total: results.length, failed, results };
}

/** 清理超过 24 小时的未完成上传分片目录 */
export function cleanupStaleUploadChunks(): number {
  const storageRoot = process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR)
    : path.join(process.cwd(), "storage");
  const chunksRoot = path.join(storageRoot, "delivery", ".chunks");
  if (!fs.existsSync(/*turbopackIgnore: true*/ chunksRoot)) return 0;

  const cutoff = Date.now() - 24 * 3600 * 1000;
  let removed = 0;
  for (const entry of fs.readdirSync(/*turbopackIgnore: true*/ chunksRoot, {
    withFileTypes: true,
  })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(chunksRoot, entry.name);
    try {
      const stat = fs.statSync(/*turbopackIgnore: true*/ full);
      if (stat.mtimeMs < cutoff) {
        fs.rmSync(/*turbopackIgnore: true*/ full, { recursive: true, force: true });
        removed += 1;
      }
    } catch {
      // ignore
    }
  }
  return removed;
}

/** 每日自动巡检一次全部已发布项目的外链与演示地址，异常自动推 Bark */
export async function runDailyAutoLinkCheckIfDue(): Promise<string> {
  const staleChunks = cleanupStaleUploadChunks();
  if (getSetting("auto_link_check_enabled") === "false") {
    return `自动外链巡检已关闭（清理过期分片目录 ${staleChunks} 个）`;
  }
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const last = (
    db
      .prepare("SELECT value FROM site_settings WHERE key = 'auto_link_check_last_date'")
      .get() as { value: string } | undefined
  )?.value;
  if (last === today) {
    return `今日（${today}）已完成外链巡检（清理过期分片 ${staleChunks} 个）`;
  }

  const report = await checkAllPublishedProjectLinks();
  db.prepare(
    `INSERT INTO site_settings (key, value) VALUES ('auto_link_check_last_date', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(today);

  if (report.failed.length > 0) {
    const summary = report.failed
      .slice(0, 5)
      .map((f) => `${f.projectTitle}(${f.label}): ${f.reason}`)
      .join("；");
    await sendBarkNotification({
      eventKind: "firing",
      title: `每日外链巡检发现 ${report.failed.length} 条异常`,
      body: summary,
      group: "codenice-links",
    }).catch(() => {});
  }

  return `巡检 ${report.total} 条外链，异常 ${report.failed.length} 条（清理过期分片 ${staleChunks} 个）`;
}
