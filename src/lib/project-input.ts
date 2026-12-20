import { detailToColumn } from "./detail";
import { normalizeVideoInput } from "./video";
import {
  deliveryFilesToColumn,
  deliveryLinksToColumn,
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
} from "./delivery";

// 后台项目表单 -> 数据库字段的统一解析（POST / PUT 共用，避免两处漂移）

export type ParsedProject = {
  title: string;
  sourceName?: string;
  sourceDir?: string;
  repoUrl?: string;
  costCents?: number | null;
  internalCode?: string;
  adminNote?: string;
  summary: string;
  cover: string | null;
  tags: string;
  category: string;
  price: string | null;
  promoPrice: string | null;
  promoEndsAt: string | null;
  sortOrder: number;
  videoId: string | null;
  status: string;
  updatedAt: string;
  deliveryUrl: string | null;
  deliveryCode: string | null;
  deliveryNote: string | null;
  deliveryFile: string | null;
  deliveryFiles: string | null;
  deliveryLinks: string | null;
  deliveryExpireDays: number;
  deliveryMaxDownloads: number;
  demoUrl: string | null;
  purchaseUrl: string | null;
  gallery: string;
  detail: string | null;
};

export type ParseResult =
  | { ok: true; data: ParsedProject }
  | { ok: false; error: string };

const trimOrNull = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
};

// 只保留 http(s) 绝对地址，避免写入 javascript: 等危险协议
const httpUrlOrNull = (v: unknown): string | null => {
  const s = trimOrNull(v);
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : null;
};

// 相对路径（如 /covers/xxx.png）或 http(s) 地址
const imageRefOrNull = (v: unknown): string | null => {
  const s = trimOrNull(v);
  if (!s) return null;
  if (s.startsWith("/")) return s;
  return /^https?:\/\//i.test(s) ? s : null;
};

const nonNegativeInt = (v: unknown, fallback = 0): number => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0) return fallback;
  // 上限防御：避免写入离谱数值
  return Math.min(n, 100000);
};

// 更新时间：必须是 YYYY-MM-DD。非法值若原样入库，sitemap 的
// new Date(p.updatedAt) 会抛 "Invalid time value" 导致整个 sitemap 路由 500。
const isoDateOrNull = (v: unknown): string | null => {
  const s = trimOrNull(v);
  if (!s) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

// 日期时间（如限时特价截止时间）：支持 YYYY-MM-DD HH:mm[:ss] 或 YYYY-MM-DDTHH:mm[:ss]
const dateTimeOrNull = (v: unknown): string | null => {
  const s = trimOrNull(v);
  if (!s) return null;
  const normalized = s.replace("T", " ");
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(normalized)) {
    return `${normalized}:00`;
  }
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(normalized)) {
    return normalized;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return `${normalized} 23:59:59`;
  }
  return null;
};

// 有效期：-1 = 永久有效，0 = 跟随站点默认，>0 = 指定天数
const expireDaysInt = (v: unknown): number => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return -1;
  return Math.min(n, 100000);
};

export function parseProjectInput(
  body: Record<string, unknown>
): ParseResult {
  const title = String(body.title ?? "").trim();
  if (!title) return { ok: false, error: "项目标题不能为空" };
  if (title.length > 200)
    return { ok: false, error: "项目标题不能超过 200 个字符" };

  // 旧客户端未提交字段时保留原值，显式提交空字符串则清空。
  const internalCode = body.internalCode == null ? undefined : String(body.internalCode).trim();
  const adminNote = body.adminNote == null ? undefined : String(body.adminNote).trim();
  if (internalCode && internalCode.length > 64)
    return { ok: false, error: "内部编码不能超过 64 个字符" };
  if (adminNote && adminNote.length > 2000)
    return { ok: false, error: "内部备注不能超过 2000 个字符" };

  const sourceName = body.sourceName == null ? undefined : String(body.sourceName).trim();
  const sourceDir = body.sourceDir == null ? undefined : String(body.sourceDir).trim();
  const repoUrl = body.repoUrl == null ? undefined : String(body.repoUrl).trim();
  if ((sourceName?.length ?? 0) > 200 || (sourceDir?.length ?? 0) > 1000 || (repoUrl?.length ?? 0) > 1000)
    return { ok: false, error: "来源最多 200 字，目录和仓库地址最多 1000 字" };
  const cost = String(body.cost ?? "").trim();
  if (cost && !/^\d{1,10}(?:\.\d{1,2})?$/.test(cost))
    return { ok: false, error: "成本价应为非负金额，最多 10 位整数和 2 位小数" };
  const costCents = body.cost === undefined ? undefined : cost ? Math.round(Number(cost) * 100) : null;

  const galleryRaw = Array.isArray(body.gallery) ? body.gallery : [];
  const gallery = galleryRaw
    .map((g) => imageRefOrNull(g))
    .filter((g): g is string => Boolean(g));

  // 多站内托管文件 + 多外链渠道（兼容旧版单字段提交；首项镜像写回旧列以兼容既有统计与导出）
  const hasExplicitFiles = Array.isArray(body.deliveryFiles);
  const deliveryFilesArr = normalizeDeliveryFiles(
    hasExplicitFiles ? body.deliveryFiles : [],
    hasExplicitFiles ? null : trimOrNull(body.deliveryFile)
  );
  const deliveryFile = deliveryFilesArr[0]?.path ?? null;

  const hasExplicitLinks = Array.isArray(body.deliveryLinks);
  const deliveryLinksArr = normalizeDeliveryLinks(
    hasExplicitLinks ? body.deliveryLinks : [],
    hasExplicitLinks ? null : httpUrlOrNull(body.deliveryUrl),
    hasExplicitLinks ? null : trimOrNull(body.deliveryCode)
  );
  const deliveryUrl = deliveryLinksArr[0]?.url ?? null;
  const deliveryCode =
    deliveryLinksArr[0]?.code ??
    (hasExplicitLinks ? null : trimOrNull(body.deliveryCode));

  const status = String(body.status ?? "published");
  const category = String(body.category ?? "featured").trim() || "featured";

  return {
    ok: true,
    data: {
      title,
      sourceName, sourceDir, repoUrl, costCents,
      internalCode,
      adminNote,
      summary: String(body.summary ?? "").slice(0, 5000),
      cover: imageRefOrNull(body.cover),
      tags: JSON.stringify(
        (Array.isArray(body.tags) ? body.tags : [])
          .map((t) => String(t).trim())
          .filter(Boolean)
          .slice(0, 30)
      ),
      category,
      price: trimOrNull(body.price),
      promoPrice: trimOrNull(body.promoPrice),
      promoEndsAt: dateTimeOrNull(body.promoEndsAt),
      sortOrder: nonNegativeInt(body.sortOrder, 0),
      videoId: normalizeVideoInput(body.videoId),
      status: status === "draft" ? "draft" : "published",
      updatedAt:
        isoDateOrNull(body.updatedAt) ?? new Date().toISOString().slice(0, 10),
      deliveryUrl,
      deliveryCode,
      deliveryNote: trimOrNull(body.deliveryNote),
      deliveryFile,
      deliveryFiles: deliveryFilesToColumn(deliveryFilesArr),
      deliveryLinks: deliveryLinksToColumn(deliveryLinksArr),
      deliveryExpireDays: expireDaysInt(body.deliveryExpireDays),
      deliveryMaxDownloads: nonNegativeInt(body.deliveryMaxDownloads, 0),
      demoUrl: httpUrlOrNull(body.demoUrl),
      purchaseUrl: httpUrlOrNull(body.purchaseUrl),
      gallery: JSON.stringify(gallery.slice(0, 20)),
      detail: detailToColumn(body.detail),
    },
  };
}
