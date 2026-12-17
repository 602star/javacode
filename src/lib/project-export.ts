// 项目导出：数据库行 -> AI 友好的 JSON 包。
//
// 关键取舍：**不导出运行时数据**。
//   - views 浏览量：线上运行产生，导进模板没有可复现意义，且回灌会污染统计
//   - created_at：同理，导出的时间语义用 updatedAt 表达即可
//
// 导出物是"给 AI 看 / 再导入"的内容资产，不是数据库备份。

import { getDb } from "./db";
import { normalizeDetail } from "./detail";
import { normalizeDeliveryFiles, normalizeDeliveryLinks } from "./delivery";
import {
  PROJECT_PACKAGE_SCHEMA_VERSION,
  slugify,
  type ProjectPackage,
  type ProjectPackageItem,
} from "./project-package";

type Row = Record<string, unknown>;

const parseJsonArray = (v: unknown): string[] => {
  try {
    const arr = JSON.parse(String(v ?? "[]"));
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

const str = (v: unknown): string | undefined => {
  const s = v === null || v === undefined ? "" : String(v).trim();
  return s === "" ? undefined : s;
};

const num = (v: unknown): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? n : 0;
};

function rowToItem(row: Row): ProjectPackageItem {
  const title = String(row.title ?? "");

  // 交付内容整块（兼容多文件 + 多外链，全空则整块省略）
  const files = normalizeDeliveryFiles(
    row.delivery_files,
    str(row.delivery_file) ?? null
  );
  const links = normalizeDeliveryLinks(
    row.delivery_links,
    str(row.delivery_url) ?? null,
    str(row.delivery_code) ?? null
  );
  const delivery = {
    file: files[0]?.path ?? str(row.delivery_file),
    url: links[0]?.url ?? str(row.delivery_url),
    code: links[0]?.code ?? str(row.delivery_code),
    note: str(row.delivery_note),
    ...(files.length > 0 ? { files } : {}),
    ...(links.length > 0 ? { links } : {}),
    expireDays: num(row.delivery_expire_days),
    maxDownloads: num(row.delivery_max_downloads),
  };
  const hasDelivery =
    files.length > 0 ||
    links.length > 0 ||
    delivery.file ||
    delivery.url ||
    delivery.code ||
    delivery.note ||
    delivery.expireDays !== 0 ||
    delivery.maxDownloads !== 0;

  const detail = normalizeDetail(row.detail);
  const hasDetail = Object.values(detail).some((v) =>
    Array.isArray(v) ? v.length > 0 : Boolean(v)
  );

  return {
    sourceId: str(row.id),
    slug: slugify(title),
    title,
    summary: String(row.summary ?? ""),
    category: String(row.category || "featured"),
    tags: parseJsonArray(row.tags),
    price: str(row.price),
    ...(num(row.sort_order) > 0 ? { sortOrder: num(row.sort_order) } : {}),
    cover: str(row.cover),
    gallery: parseJsonArray(row.gallery),
    videoId: str(row.video_id),
    demoUrl: str(row.demo_url),
    purchaseUrl: str(row.purchase_url),
    status: row.status === "draft" ? "draft" : "published",
    updatedAt: str(row.updated_at),
    delivery: hasDelivery ? delivery : undefined,
    detail: hasDetail ? detail : undefined,
  };
}

/**
 * 导出项目包。
 *
 * @param ids 指定项目 id；省略则导出全部项目
 */
export function exportProjectPackage(opts?: {
  ids?: string[];
  siteName?: string;
  baseUrl?: string;
}): ProjectPackage {
  const db = getDb();

  const ids = opts?.ids?.filter(Boolean) ?? [];
  const rows = (
    ids.length > 0
      ? db
          .prepare(
            `SELECT * FROM projects WHERE id IN (${ids.map(() => "?").join(",")}) AND deleted_at IS NULL
             ORDER BY updated_at DESC`
          )
          .all(...ids)
      : db
          .prepare("SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY updated_at DESC")
          .all()
  ) as Row[];

  const projects = rows.map(rowToItem);

  // 词表：导出全站分类与标签，让 AI 生成新项目时知道有哪些既有取值可复用
  let categories: ProjectPackage["categories"] = [];
  try {
    categories = db
      .prepare("SELECT slug, label, sort FROM categories ORDER BY sort ASC, slug ASC")
      .all() as ProjectPackage["categories"];
  } catch {
    categories = [];
  }

  let tags: string[] = [];
  try {
    tags = (
      db.prepare("SELECT name FROM tags ORDER BY sort ASC, id ASC").all() as Array<{
        name: string;
      }>
    ).map((t) => t.name);
  } catch {
    tags = [];
  }

  return {
    schemaVersion: PROJECT_PACKAGE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    site: opts?.siteName || opts?.baseUrl
      ? { name: opts?.siteName, baseUrl: opts?.baseUrl }
      : undefined,
    categories,
    tags,
    projects,
  };
}