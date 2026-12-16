import { getDb } from "./db";
import { normalizeDeliveryLinks } from "./delivery";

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
