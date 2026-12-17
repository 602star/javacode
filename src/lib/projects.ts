import { getDb } from "./db";
import { TECH_TAGS } from "./constants";
import { normalizeDetail, type ProjectDetail } from "./detail";
import { extractTechProfile } from "./project-search";
import {
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
  type DeliveryFileItem,
  type DeliveryLinkItem,
} from "./delivery";

export type Project = {
  id: string;
  title: string;
  summary: string;
  cover?: string; // 封面图（可放本地 /public/covers/，由后台上传）
  tags: string[]; // 技术栈标签
  category: string; // 分类 slug（可后台维护，故不用字面量联合类型）
  views: number;
  price?: string; // 如 "¥99"
  promoPrice?: string; // 限时活动价，如 "¥69"
  promoEndsAt?: string; // 限时活动截止时间，如 "2026-12-31 23:59:59"
  sortOrder?: number; // 排序权重，越大越靠前（置顶）
  updatedAt: string;
  videoId?: string; // B 站视频编号，可选
  demoUrl?: string; // 在线演示地址，可选
  purchaseUrl?: string; // 第三方发卡/购买直达链接，可选
  gallery: string[]; // 项目相册（多图）
  // —— 交付内容（兑换成功后才展示）——
  deliveryUrl?: string; // 网盘链接 / 下载地址
  deliveryCode?: string; // 网盘提取码
  deliveryNote?: string; // 交付说明（如"解压密码 xxxx"）
  // —— 交付防护 ——
  deliveryFile?: string; // 站内托管主文件（兼容旧字段）
  deliveryFiles?: DeliveryFileItem[]; // 多站内托管文件（含通用共享资源）
  deliveryLinks?: DeliveryLinkItem[]; // 多外链渠道（各自带独立提取码与说明）
  deliveryExpireDays?: number; // 下载凭证有效期（天），0 = 不过期
  deliveryMaxDownloads?: number; // 下载次数上限，0 = 不限
  // —— 详情内容模块（公开可见）——
  detail: ProjectDetail;
};

type ProjectRow = {
  id: string;
  title: string;
  summary: string;
  cover: string | null;
  tags: string;
  category: string;
  views: number;
  price: string | null;
  promo_price?: string | null;
  promo_ends_at?: string | null;
  sort_order?: number | null;
  difficulty?: string | null;
  video_id: string | null;
  updated_at: string;
  status: string;
  delivery_url: string | null;
  delivery_code: string | null;
  delivery_note: string | null;
  demo_url: string | null;
  purchase_url?: string | null;
  gallery: string | null;
  delivery_file: string | null;
  delivery_files?: string | null;
  delivery_links?: string | null;
  delivery_expire_days: number | null;
  delivery_max_downloads: number | null;
  detail: string | null;
};

/**
 * 公开可见的项目投影。
 *
 * 刻意排除 deliveryUrl / deliveryCode / deliveryNote / deliveryFile：
 * 这些字段一旦进入返回值，就会被服务端组件序列化进 RSC 载荷发给浏览器，
 * 未登录访客查看网页源码即可拿到网盘地址与提取码，等于绕过付费。
 *
 * 需要交付信息时用 withDelivery()，且只在核销校验通过后调用。
 */
function rowToProject(row: ProjectRow): Project {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tags || "[]");
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    cover: row.cover ?? undefined,
    tags,
    category: row.category || "featured",
    views: row.views,
    price: row.price ?? undefined,
    promoPrice: row.promo_price ?? undefined,
    promoEndsAt: row.promo_ends_at ?? undefined,
    sortOrder: row.sort_order ?? 0,
    updatedAt: row.updated_at,
    videoId: row.video_id ?? undefined,
    // 交付字段不在此注入，见函数上方说明
    deliveryExpireDays: row.delivery_expire_days ?? 0,
    deliveryMaxDownloads: row.delivery_max_downloads ?? 0,
    demoUrl: row.demo_url ?? undefined,
    purchaseUrl: row.purchase_url ?? undefined,
    gallery: (() => {
      try {
        const g = JSON.parse(row.gallery || "[]");
        return Array.isArray(g) ? g.filter((x) => typeof x === "string") : [];
      } catch {
        return [];
      }
    })(),
    detail: normalizeDetail(row.detail),
  };
}

/**
 * 补上交付字段（仅限已通过核销 / 凭证校验后调用）。
 * 与 rowToProject 分开，避免"不小心把敏感字段发给所有人"。
 */
export function withDelivery(row: ProjectRow): Project {
  const deliveryFiles = normalizeDeliveryFiles(
    row.delivery_files,
    row.delivery_file
  );
  const deliveryLinks = normalizeDeliveryLinks(
    row.delivery_links,
    row.delivery_url,
    row.delivery_code
  );
  return {
    ...rowToProject(row),
    deliveryUrl: deliveryLinks[0]?.url ?? row.delivery_url ?? undefined,
    deliveryCode: deliveryLinks[0]?.code ?? row.delivery_code ?? undefined,
    deliveryNote: row.delivery_note ?? undefined,
    deliveryFile: deliveryFiles[0]?.path ?? row.delivery_file ?? undefined,
    deliveryFiles,
    deliveryLinks,
  };
}

/**
 * 取「含交付字段」的已发布项目。
 *
 * 仅供已通过核销 / 凭证校验的调用方使用（详情页解锁后、兑换接口）。
 * 常规页面渲染一律用 getProjectById()，避免交付信息进入 RSC 载荷。
 */
// 定时上架守卫：已发布、未进入回收站且未设未来 publish_at（或已到点）才对前台公开
export const PUBLIC_PUBLISHED_WHERE =
  "status = 'published' AND deleted_at IS NULL AND (publish_at IS NULL OR publish_at = '' OR publish_at <= datetime('now','localtime'))";

export function getProjectForDelivery(id: string): Project | undefined {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM projects WHERE id = ? AND ${PUBLIC_PUBLISHED_WHERE}`)
    .get(id) as ProjectRow | undefined;
  return row ? withDelivery(row) : undefined;
}

/**
 * 取「含交付字段」的项目（不限上下架状态）。
 *
 * 仅供以下已授权/内部场景使用：
 * - 兑换前判定项目是否存在及是否已下架；
 * - 已购用户通过兑换码找回历史交付内容（项目下架后仍保障售后）；
 * - 管理员手动发放凭证时发送含提取码/说明的邮件。
 */
export function getProjectForDeliveryAnyStatus(
  id: string
): (Project & { status: string }) | undefined {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM projects WHERE id = ?")
    .get(id) as ProjectRow | undefined;
  return row ? { ...withDelivery(row), status: row.status } : undefined;
}

/**
 * 列表用的轻量投影：只取卡片真正渲染的列。
 *
 * 卡片只用到 id/title/summary/cover/tags/category/price/views/updatedAt，
 * 而 detail（每项约 1KB）与 gallery 只属于详情页。此前 SELECT * 会把它们
 * 一并序列化进首页 RSC 载荷（实测约 39KB，其中 detail 占大头）。
 */
export type ProjectCardData = Pick<
  Project,
  | "id"
  | "title"
  | "summary"
  | "cover"
  | "tags"
  | "category"
  | "views"
  | "price"
  | "promoPrice"
  | "promoEndsAt"
  | "updatedAt"
> & {
  sortOrder?: number;
  hasDemo?: boolean;
  hasVideo?: boolean;
  difficulty?: "入门" | "进阶" | "高级";
  javaVersions?: string[];
  springBootVersions?: string[];
  infra?: string[];
  searchText?: string;
};

const CARD_COLUMNS =
  "id, title, summary, cover, tags, category, views, price, promo_price, promo_ends_at, sort_order, demo_url, video_id, updated_at, " +
  "json_extract(detail, '$.difficulty') AS difficulty, " +
  "json_extract(detail, '$.techStack') AS detail_tech_stack, " +
  "json_extract(detail, '$.versions') AS detail_versions, " +
  "json_extract(detail, '$.topics') AS detail_topics, " +
  "json_extract(detail, '$.suitableFor') AS detail_suitable_for";

type CardRow = Partial<ProjectRow> & {
  detail_tech_stack?: string | null;
  detail_versions?: string | null;
  detail_topics?: string | null;
  detail_suitable_for?: string | null;
};

function parseJsonField<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseDifficulty(v: unknown): "入门" | "进阶" | "高级" | undefined {
  if (v === "入门" || v === "进阶" || v === "高级") return v;
  return undefined;
}

function rowToCard(row: CardRow): ProjectCardData {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tags || "[]");
  } catch {
    tags = [];
  }
  const cleanTags = Array.isArray(tags) ? tags : [];
  const profile = extractTechProfile({
    title: row.title,
    summary: row.summary ?? "",
    tags: cleanTags,
    techStack: parseJsonField<Array<{ label?: string; value?: string }>>(
      row.detail_tech_stack,
      []
    ),
    versions: parseJsonField<string[]>(row.detail_versions, []),
    topics: parseJsonField<string[]>(row.detail_topics, []),
    suitableFor: parseJsonField<string[]>(row.detail_suitable_for, []),
  });

  return {
    id: row.id as string,
    title: row.title as string,
    summary: row.summary ?? "",
    cover: row.cover ?? undefined,
    tags: cleanTags,
    category: row.category || "featured",
    views: row.views ?? 0,
    price: row.price ?? undefined,
    promoPrice: row.promo_price ?? undefined,
    promoEndsAt: row.promo_ends_at ?? undefined,
    sortOrder: Number(row.sort_order) || 0,
    hasDemo: Boolean(row.demo_url && String(row.demo_url).trim()),
    hasVideo: Boolean(row.video_id && String(row.video_id).trim()),
    difficulty: parseDifficulty(row.difficulty),
    javaVersions: profile.javaVersions.length ? profile.javaVersions : undefined,
    springBootVersions: profile.springBootVersions.length
      ? profile.springBootVersions
      : undefined,
    infra: profile.infra.length ? profile.infra : undefined,
    searchText: profile.searchText || undefined,
    updatedAt: row.updated_at as string,
  };
}

// 前台：只读已发布且已到上架时间的项目（卡片字段，供列表 / sitemap / 标签聚合使用）
export function getProjects(): ProjectCardData[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ${CARD_COLUMNS} FROM projects
        WHERE ${PUBLIC_PUBLISHED_WHERE}
        ORDER BY sort_order DESC, updated_at DESC`
    )
    .all() as Partial<ProjectRow>[];
  return rows.map(rowToCard);
}

/**
 * 相关项目：按标签交集在 SQL 里筛，只取卡片列。
 *
 * 旧实现拉全部项目（含 detail 大字段）再在 JS 里按 tags 求交集，
 * 随目录增长线性变慢，且每次渲染浪费约 10KB 数据。
 * tags 是 JSON 文本，用 json_each 精确匹配，避免 LIKE 误命中。
 */
export function getRelatedProjects(
  projectId: string,
  tags: string[],
  limit = 3
): ProjectCardData[] {
  if (tags.length === 0) return [];
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ${CARD_COLUMNS} FROM projects p
        WHERE p.status = 'published'
          AND p.deleted_at IS NULL
          AND (p.publish_at IS NULL OR p.publish_at = '' OR p.publish_at <= datetime('now','localtime'))
          AND p.id <> ?
          AND EXISTS (
            SELECT 1 FROM json_each(p.tags) je
             WHERE je.value IN (SELECT value FROM json_each(?))
          )
        ORDER BY p.views DESC
        LIMIT ?`
    )
    .all(projectId, JSON.stringify(tags), limit) as Partial<ProjectRow>[];
  return rows.map(rowToCard);
}

// 按 id 查找已发布且已到上架时间的项目（公开投影，不含交付字段）
export function getProjectById(id: string): Project | undefined {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM projects WHERE id = ? AND ${PUBLIC_PUBLISHED_WHERE}`)
    .get(id) as ProjectRow | undefined;
  return row ? rowToProject(row) : undefined;
}

// 按 id 查找项目（不限上下架状态，公开投影，仅供管理员预览草稿/下架页）
export function getProjectByIdAnyStatus(
  id: string
): (Project & { status: string }) | undefined {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL")
    .get(id) as ProjectRow | undefined;
  return row ? { ...rowToProject(row), status: row.status } : undefined;
}

// 浏览量真实累加（详情页服务端调用）
export function incrementViews(id: string): void {
  try {
    getDb()
      .prepare("UPDATE projects SET views = views + 1 WHERE id = ?")
      .run(id);
  } catch {
    // 统计失败不影响页面渲染
  }
}

// 是否已配置交付内容
// 交付防护策略：项目级覆盖站点默认
//   -1 = 永久有效；0 = 跟随站点默认；>0 = 指定天数（0 天 = 不限制次数）
export function resolveExpireDays(
  projectDays: number | undefined,
  siteDays: number
): number {
  const p = Number(projectDays ?? 0);
  if (p < 0) return 0; // 永久 -> computeExpiry(0) 返回 null
  if (p > 0) return p;
  return Math.max(0, Number(siteDays) || 0);
}

export function resolveMaxDownloads(
  projectMax: number | undefined,
  siteMax: number
): number {
  const p = Number(projectMax ?? 0);
  if (p > 0) return p;
  return Math.max(0, Number(siteMax) || 0);
}

export function hasDelivery(project: Project): boolean {
  return Boolean(
    (project.deliveryFiles && project.deliveryFiles.length > 0) ||
      (project.deliveryLinks && project.deliveryLinks.length > 0) ||
      project.deliveryUrl ||
      project.deliveryCode ||
      project.deliveryNote ||
      project.deliveryFile
  );
}

/**
 * 脱敏的交付清单预览（仅供未解锁详情页展示文件名称与体积，绝不返回路径/链接/提取码）
 */
export function getDeliveryPreviewSummary(id: string): {
  files: Array<{ label: string; size?: number }>;
  linkLabels: string[];
} {
  const row = getDb()
    .prepare(
      "SELECT delivery_file, delivery_files, delivery_url, delivery_code, delivery_links FROM projects WHERE id = ?"
    )
    .get(id) as
    | {
        delivery_file: string | null;
        delivery_files: string | null;
        delivery_url: string | null;
        delivery_code: string | null;
        delivery_links: string | null;
      }
    | undefined;
  if (!row) return { files: [], linkLabels: [] };
  const files = normalizeDeliveryFiles(row.delivery_files, row.delivery_file).map(
    (f) => ({ label: f.label, ...(f.size ? { size: f.size } : {}) })
  );
  const linkLabels = normalizeDeliveryLinks(
    row.delivery_links,
    row.delivery_url,
    row.delivery_code
  ).map((l) => l.label);
  return { files, linkLabels };
}

// 获取全部技术栈标签（去重，按 TECH_TAGS 预定义顺序，用于筛选 chips）
export function getAllTags(projects: Array<{ tags: string[] }> = getProjects()): string[] {
  const set = new Set<string>();
  projects.forEach((p) => p.tags.forEach((t) => set.add(t)));
  const ordered = TECH_TAGS.filter(
    (t) => t !== "全部" && set.has(t as string)
  );
  const rest = Array.from(set).filter(
    (t) => !TECH_TAGS.includes(t as (typeof TECH_TAGS)[number])
  );
  return [...ordered, ...rest];
}
