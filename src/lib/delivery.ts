// 多渠道交付模型与清洗工具（纯函数，客户端/服务端共用）
// 支持：
//   1. 多个站内托管文件（含跨项目复用的通用资源文件）
//   2. 多个外链网盘渠道（各自独立提取码与说明）
// 同时完全向后兼容旧版单字段 delivery_file / delivery_url / delivery_code。

export type DeliveryFileItem = {
  label: string; // 展示名，如「项目源码包」「通用环境搭建手册」
  path: string; // storage 下相对路径，如 delivery/shared/xxx.pdf
  size?: number; // 文件大小（字节，可选）
};

export type DeliveryLinkItem = {
  label: string; // 渠道名，如「百度网盘」「夸克网盘（备用）」
  url: string; // http(s)://...
  code?: string; // 该渠道提取码（可选）
  note?: string; // 该渠道补充说明（可选）
};

/** 校验并规范化站内托管文件相对路径（仅允许 delivery/ 下且禁止 ..） */
export function normalizeDeliveryPath(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!s || !s.startsWith("delivery/") || s.includes("..")) return null;
  return s;
}

/** 从路径推导默认展示名（去掉前缀时间戳） */
export function defaultFileLabel(relPath: string): string {
  const base = relPath.split("/").pop() || relPath;
  return base.replace(/^\d{10,}-/, "") || base;
}

/** 按域名推导默认外链渠道名 */
export function inferLinkLabel(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes("pan.baidu.com")) return "百度网盘";
  if (lower.includes("pan.quark.cn")) return "夸克网盘";
  if (lower.includes("alipan.com") || lower.includes("aliyundrive.com"))
    return "阿里云盘";
  if (lower.includes("123pan.com") || lower.includes("123684.com") || lower.includes("123865.com"))
    return "123云盘";
  if (lower.includes("lanzou")) return "蓝奏云";
  if (lower.includes("github.com") || lower.includes("gitee.com")) return "代码仓库";
  return "网盘下载";
}

function parseJsonInput(raw: unknown): unknown {
  if (typeof raw === "string") {
    if (!raw.trim()) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return raw;
}

/** 清洗多站内文件列表（按 path 去重，自动合并旧版单文件字段） */
export function normalizeDeliveryFiles(
  rawFiles: unknown,
  legacyFile?: string | null
): DeliveryFileItem[] {
  const arr = parseJsonInput(rawFiles);
  const out: DeliveryFileItem[] = [];
  const seen = new Set<string>();

  if (Array.isArray(arr)) {
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      const p = normalizeDeliveryPath(o.path);
      if (!p || seen.has(p)) continue;
      seen.add(p);
      const label = String(o.label ?? "").trim().slice(0, 80) || defaultFileLabel(p);
      const sizeNum = Number(o.size);
      out.push({
        label,
        path: p,
        ...(Number.isFinite(sizeNum) && sizeNum > 0
          ? { size: Math.floor(sizeNum) }
          : {}),
      });
      if (out.length >= 20) break;
    }
  }

  const leg = normalizeDeliveryPath(legacyFile);
  if (leg && !seen.has(leg)) {
    out.unshift({ label: defaultFileLabel(leg), path: leg });
  }

  return out;
}

/** 清洗多外链渠道列表（按 url 去重，自动合并旧版单外链字段） */
export function normalizeDeliveryLinks(
  rawLinks: unknown,
  legacyUrl?: string | null,
  legacyCode?: string | null
): DeliveryLinkItem[] {
  const arr = parseJsonInput(rawLinks);
  const out: DeliveryLinkItem[] = [];
  const seen = new Set<string>();

  if (Array.isArray(arr)) {
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      const url = String(o.url ?? "").trim();
      if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      const label =
        String(o.label ?? "").trim().slice(0, 40) || inferLinkLabel(url);
      const code = String(o.code ?? "").trim().slice(0, 40) || undefined;
      const note = String(o.note ?? "").trim().slice(0, 200) || undefined;
      out.push({
        label,
        url,
        ...(code ? { code } : {}),
        ...(note ? { note } : {}),
      });
      if (out.length >= 20) break;
    }
  }

  const legUrl = String(legacyUrl ?? "").trim();
  if (/^https?:\/\//i.test(legUrl) && !seen.has(legUrl)) {
    const legCode = String(legacyCode ?? "").trim().slice(0, 40) || undefined;
    out.unshift({
      label: inferLinkLabel(legUrl),
      url: legUrl,
      ...(legCode ? { code: legCode } : {}),
    });
  }

  return out;
}

export function deliveryFilesToColumn(files: DeliveryFileItem[]): string | null {
  return files.length > 0 ? JSON.stringify(files) : null;
}

export function deliveryLinksToColumn(links: DeliveryLinkItem[]): string | null {
  return links.length > 0 ? JSON.stringify(links) : null;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
