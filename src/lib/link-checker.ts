import fs from "node:fs";
import path from "node:path";
import dns from "node:dns/promises";
import net from "node:net";
import { getDb } from "./db";
import { getDeliveryDir, getImportTmpDir, getMediaChunksDir } from "./storage-paths";
import { normalizeDeliveryLinks } from "./delivery";
import { getSetting } from "./settings";
import { sendBarkNotification } from "./observability/bark";
import { renderSystemTemplate } from "./email-templates";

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

function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  // 处理 IPv4-mapped IPv6（如 ::ffff:127.0.0.1）
  const mapped = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (net.isIPv4(mapped)) {
    const parts = mapped.split(".").map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) {
      return true;
    }
    return false;
  }
  return true;
}

async function isPublicHttpUrl(raw: string): Promise<boolean> {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) {
      return false;
    }
    if (net.isIP(h)) {
      return !isPrivateIp(h);
    }
    const addrs = await dns.lookup(h, { all: true });
    if (!addrs.length) return false;
    return addrs.every((a) => !isPrivateIp(a.address));
  } catch {
    return false;
  }
}

async function readTextLimited(res: Response, maxBytes = 65536): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remain = maxBytes - total;
      if (value.byteLength > remain) {
        chunks.push(value.subarray(0, remain));
        total += remain;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

const MAX_REDIRECTS = 5;

async function probeUrl(url: string): Promise<{ ok: boolean; status: number | null; reason: string }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 8000);
  try {
    let currentUrl = url;
    let res: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(await isPublicHttpUrl(currentUrl))) {
        return { ok: false, status: null, reason: "非公网 http/https 地址，已拦截" };
      }
      res = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: ac.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; CodeniceLinkChecker/1.0; +https://codenice.local)",
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        res.body?.cancel().catch(() => {});
        if (!loc) break;
        if (hop === MAX_REDIRECTS) {
          return { ok: false, status: res.status, reason: "重定向次数过多" };
        }
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      break;
    }
    if (!res) {
      return { ok: false, status: null, reason: "未收到响应" };
    }
    if (res.status >= 400) {
      res.body?.cancel().catch(() => {});
      return { ok: false, status: res.status, reason: `HTTP ${res.status}` };
    }
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("text/plain")) {
      const text = await readTextLimited(res, 65536);
      for (const re of DEAD_TEXT_PATTERNS) {
        if (re.test(text)) {
          return {
            ok: false,
            status: res.status,
            reason: `页面提示失效（匹配：${re.source}）`,
          };
        }
      }
    } else {
      res.body?.cancel().catch(() => {});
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

/** 清理超过 24 小时的未完成上传分片目录与临时导入包 */
export function cleanupStaleUploadChunks(): number {
  const cutoff = Date.now() - 24 * 3600 * 1000;
  let removed = 0;

  // 分片目录（交付文件 + 媒体/导入包）
  const chunkDirs = [
    path.join(getDeliveryDir(), ".chunks"),
    getMediaChunksDir(),
  ];
  for (const chunksRoot of chunkDirs) {
    if (!fs.existsSync(/*turbopackIgnore: true*/ chunksRoot)) continue;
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
  }

  // 未确认导入的临时 ZIP 文件
  const importTmp = getImportTmpDir();
  if (fs.existsSync(/*turbopackIgnore: true*/ importTmp)) {
    for (const entry of fs.readdirSync(/*turbopackIgnore: true*/ importTmp, {
      withFileTypes: true,
    })) {
      if (!entry.isFile()) continue;
      const full = path.join(importTmp, entry.name);
      try {
        const stat = fs.statSync(/*turbopackIgnore: true*/ full);
        if (stat.mtimeMs < cutoff) {
          fs.rmSync(/*turbopackIgnore: true*/ full, { force: true });
          removed += 1;
        }
      } catch {
        // ignore
      }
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
    const brokenList = report.failed
      .slice(0, 5)
      .map((f) => `- ${f.projectTitle}(${f.label}): ${f.reason}`)
      .join("\n");
    const tpl = renderSystemTemplate("push_link_broken", {
      siteName: getSetting("site_name") || "源仓",
      brokenCount: report.failed.length,
      checkedCount: report.total,
      brokenList,
    });
    await sendBarkNotification({
      eventKind: "firing",
      title: tpl.subject,
      body: tpl.body,
      group: "codenice-links",
    }).catch(() => {});
  }

  return `巡检 ${report.total} 条外链，异常 ${report.failed.length} 条（清理过期分片 ${staleChunks} 个）`;
}
