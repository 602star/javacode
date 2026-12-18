// 演示视频地址解析与校验（纯函数，客户端/服务端均可安全引入）
// 支持两类来源：
//   1. B 站视频：BV 号 / av 号 / 完整 B 站链接（自动提取编号）
//   2. 直链 MP4：http(s)://... 或站内相对路径 /...

export type VideoSource =
  | {
      kind: "bilibili";
      id: string;
      embedUrl: string;
      externalUrl: string;
    }
  | {
      kind: "direct";
      url: string;
    };

const BV_RE = /\b(BV[0-9A-Za-z]{10,12})\b/;
const AV_RE = /\bav(\d{4,12})\b/i;

/**
 * 清洗并规范化视频输入：
 * - 完整 B 站链接（如 https://www.bilibili.com/video/BV1xx411c7mD/?p=2）自动提取为 BV1xx411c7mD
 * - 纯 BV / av 编号原样保留
 * - 直链视频地址（http(s)://... 或 /...）保留安全地址
 * - 非法协议（如 javascript:）或无法识别的文本返回 null
 */
export function normalizeVideoInput(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // 1) B 站 BV 号（含完整链接中提取）
  const bv = BV_RE.exec(s);
  if (bv && (/^BV/i.test(s) || /bilibili\.com|b23\.tv/i.test(s))) {
    return bv[1];
  }

  // 2) B 站 av 号（含完整链接中提取）
  const av = AV_RE.exec(s);
  if (av && (/^av/i.test(s) || /bilibili\.com/i.test(s))) {
    return `av${av[1]}`;
  }

  // 3) 直链 MP4 / 视频地址（仅允许 http(s) 或站内相对路径）
  if (/^https?:\/\//i.test(s)) {
    return s;
  }
  if (s.startsWith("/") && !s.startsWith("//") && !s.includes("..")) {
    return s;
  }

  return null;
}

/** 将入库后的 videoId 解析为前台可播放结构 */
export function parseVideoSource(raw: string | undefined | null): VideoSource | null {
  const norm = normalizeVideoInput(raw);
  if (!norm) return null;

  if (/^BV[0-9A-Za-z]{10,12}$/.test(norm)) {
    return {
      kind: "bilibili",
      id: norm,
      embedUrl: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(norm)}&high_quality=1&autoplay=0`,
      externalUrl: `https://www.bilibili.com/video/${encodeURIComponent(norm)}`,
    };
  }

  if (/^av\d{4,12}$/i.test(norm)) {
    const aid = norm.replace(/^av/i, "");
    return {
      kind: "bilibili",
      id: norm,
      embedUrl: `https://player.bilibili.com/player.html?aid=${encodeURIComponent(aid)}&high_quality=1&autoplay=0`,
      externalUrl: `https://www.bilibili.com/video/av${encodeURIComponent(aid)}`,
    };
  }

  return { kind: "direct", url: norm };
}

/** 判断相册条目是否为视频（按扩展名，忽略查询串；客户端/服务端通用） */
export function isVideoUrl(u: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(u);
}
