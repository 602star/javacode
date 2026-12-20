// 项目导入 / 导出（AI 友好）的 JSON 契约。
//
// 设计目标（三个约束同时满足）：
//   1. AI 好生成 —— 字段扁平、命名直白、可选字段都有合理缺省，无需嵌套技巧
//   2. 人好读   —— 顶层带分类 / 标签词表，一眼看清项目引用了什么
//   3. 导入好校验 —— 逐字段收集错误，报告带 JSON 路径，定位到具体字段
//
// 纯类型与纯函数模块：无 Node / DB 依赖，客户端组件可安全引入。

import {
  normalizeDetail,
  toDifficulty,
  DIFFICULTY_LEVELS,
  type ProjectDetail,
} from "./detail";
import {
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
  type DeliveryFileItem,
  type DeliveryLinkItem,
} from "./delivery";

export const PROJECT_PACKAGE_SCHEMA_VERSION = 1;

// 导出 / 导入的顶层结构
export type ProjectPackage = {
  schemaVersion: number;
  exportedAt?: string;
  site?: { name?: string; baseUrl?: string };
  categories: Array<{ slug: string; label: string; sort?: number }>;
  tags: string[];
  projects: ProjectPackageItem[];
};

export type ProjectPackageDelivery = {
  file?: string;
  url?: string;
  code?: string;
  note?: string;
  files?: DeliveryFileItem[];
  links?: DeliveryLinkItem[];
  expireDays?: number; // -1 永久 / 0 跟随站点默认 / >0 天数
  maxDownloads?: number; // 0 = 不限
};

export type ProjectPackageItem = {
  // 稳定业务标识（仅用于人工对照与日志，不参与主键）
  sourceId?: string;
  slug?: string;
  title: string;
  summary?: string;
  category?: string;
  tags?: string[];
  price?: string;
  sortOrder?: number;
  cover?: string;
  gallery?: string[];
  videoId?: string;
  demoUrl?: string;
  purchaseUrl?: string;
  status?: "published" | "draft";
  updatedAt?: string;
  delivery?: ProjectPackageDelivery;
  detail?: Partial<ProjectDetail>;
};

// —— 校验结果 ——

export type Issue = {
  path: string; // 如 projects[2].detail.techStack[1].value
  message: string;
  level: "error" | "warning";
};

export type ValidateResult =
  | { ok: true; data: ProjectPackage; issues: Issue[] }
  | { ok: false; issues: Issue[] };

const isObj = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);

const asStr = (v: unknown): string =>
  typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);

const httpUrl = (v: unknown): string | null => {
  const s = asStr(v).trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : null;
};

// 图片引用：站内相对路径或 http(s)
const imageRef = (v: unknown): string | null => {
  const s = asStr(v).trim();
  if (!s) return null;
  if (s.startsWith("/")) return s;
  return /^https?:\/\//i.test(s) ? s : null;
};

// 交付文件只允许 storage/delivery 下的相对路径（与 project-input.ts 一致）
const deliveryFileRef = (v: unknown): string | null => {
  const s = asStr(v).trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!s) return null;
  if (!s.startsWith("delivery/") || s.includes("..")) return null;
  return s;
};

const clampInt = (v: unknown, fallback: number, min = 0, max = 100000): number => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.min(n, max);
};

// 有效期：-1 = 永久，0 = 跟随站点默认，>0 = 天数
const expireDays = (v: unknown): number => {
  if (v === undefined || v === null || v === "") return 0;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return -1;
  return Math.min(n, 100000);
};

const strList = (v: unknown): string[] => {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (x === null || x === undefined || typeof x === "object") continue;
    const s = String(x).trim();
    if (s) out.push(s);
  }
  return out;
};

const isoDate = (v: unknown): string | null => {
  const s = asStr(v).trim();
  if (!s) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

// 由标题生成稳定 slug（仅展示 / 对照用，不参与主键）
export function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.slice(0, 60) || "project";
}

/**
 * 校验并规范化一份导入包。
 *
 * 语义：**导入即新建**。
 *   - sourceId / slug 仅作对照与追溯，绝不作为主键（避免重复导入主键冲突）
 *   - 不做任何覆盖：已存在的项目不受影响
 *
 * 容错策略：结构级错误（schemaVersion 不合法、projects 非数组）直接 fail；
 * 单个项目的问题尽量降级为 warning 并继续，只有缺少标题这种致命问题才算 error。
 */
export function validateProjectPackage(raw: unknown): ValidateResult {
  const issues: Issue[] = [];

  if (!isObj(raw)) {
    return {
      ok: false,
      issues: [{ path: "$", message: "顶层必须是 JSON 对象", level: "error" }],
    };
  }

  // schemaVersion：缺省视为 1，但非法值直接拒绝
  let schemaVersion = PROJECT_PACKAGE_SCHEMA_VERSION;
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== null) {
    const v = Number(raw.schemaVersion);
    if (!Number.isInteger(v) || v < 1) {
      return {
        ok: false,
        issues: [
          {
            path: "$.schemaVersion",
            message: `schemaVersion 必须是不小于 1 的整数，当前为 ${JSON.stringify(raw.schemaVersion)}`,
            level: "error",
          },
        ],
      };
    }
    if (v > PROJECT_PACKAGE_SCHEMA_VERSION) {
      issues.push({
        path: "$.schemaVersion",
        message: `模板版本 ${v} 高于当前支持的 ${PROJECT_PACKAGE_SCHEMA_VERSION}，部分字段可能被忽略`,
        level: "warning",
      });
    }
    schemaVersion = Math.min(v, PROJECT_PACKAGE_SCHEMA_VERSION);
  }

  if (!Array.isArray(raw.projects)) {
    return {
      ok: false,
      issues: [
        { path: "$.projects", message: "projects 必须是数组", level: "error" },
      ],
    };
  }
  if (raw.projects.length === 0) {
    return {
      ok: false,
      issues: [
        { path: "$.projects", message: "projects 为空，没有可导入的项目", level: "error" },
      ],
    };
  }
  if (raw.projects.length > 500) {
    return {
      ok: false,
      issues: [
        {
          path: "$.projects",
          message: `单次最多导入 500 个项目，当前 ${raw.projects.length} 个`,
          level: "error",
        },
      ],
    };
  }

  // 顶层词表
  const categories: ProjectPackage["categories"] = [];
  if (raw.categories !== undefined && !Array.isArray(raw.categories)) {
    issues.push({
      path: "$.categories",
      message: "categories 必须是数组，已忽略",
      level: "warning",
    });
  } else if (Array.isArray(raw.categories)) {
    raw.categories.forEach((c, i) => {
      if (!isObj(c)) {
        issues.push({
          path: `$.categories[${i}]`,
          message: "分类必须是对象，已丢弃",
          level: "warning",
        });
        return;
      }
      const slug = asStr(c.slug).trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
      const label = asStr(c.label).trim();
      if (!slug || !label) {
        issues.push({
          path: `$.categories[${i}]`,
          message: "分类缺少合法 slug 或 label，已丢弃",
          level: "warning",
        });
        return;
      }
      categories.push({ slug, label, sort: clampInt(c.sort, i + 1, 0) });
    });
  }

  if (raw.tags !== undefined && !Array.isArray(raw.tags)) {
    issues.push({
      path: "$.tags",
      message: "tags 必须是数组，已忽略",
      level: "warning",
    });
  }
  const tags = strList(raw.tags);

  const knownCategories = new Set(categories.map((c) => c.slug));

  const projects: ProjectPackageItem[] = [];
  const seenTitles = new Map<string, number>();

  raw.projects.forEach((p, i) => {
    const at = `projects[${i}]`;
    if (!isObj(p)) {
      issues.push({
        path: at,
        message: "项目必须是对象，已丢弃",
        level: "error",
      });
      return;
    }

    const title = asStr(p.title).trim();
    if (!title) {
      issues.push({
        path: `${at}.title`,
        message: "缺少标题，该项目无法导入",
        level: "error",
      });
      return;
    }
    if (title.length > 200) {
      issues.push({
        path: `${at}.title`,
        message: `标题超过 200 字，已截断`,
        level: "warning",
      });
    }
    const safeTitle = title.slice(0, 200);

    // 标题重复提示：导入即新建，重复会产生多个同名项目，值得提醒
    const prev = seenTitles.get(safeTitle);
    if (prev !== undefined) {
      issues.push({
        path: `${at}.title`,
        message: `标题与 projects[${prev}] 重复；导入即新建，将产生重复项目`,
        level: "warning",
      });
    } else {
      seenTitles.set(safeTitle, i);
    }

    // 分类：未提供则回落 featured；引用了词表外的分类给 warning
    let category = asStr(p.category).trim() || "featured";
    if (p.category && knownCategories.size > 0 && !knownCategories.has(category)) {
      issues.push({
        path: `${at}.category`,
        message: `分类「${category}」不在顶层 categories 词表中，导入时将自动补建`,
        level: "warning",
      });
    }
    category = category.replace(/[^a-zA-Z0-9_-]/g, "") || "featured";

    // 封面 / 相册
    const cover = imageRef(p.cover);
    if (p.cover && !cover) {
      issues.push({
        path: `${at}.cover`,
        message: "封面不是合法图片路径，已忽略",
        level: "warning",
      });
    }
    const galleryRaw = Array.isArray(p.gallery) ? p.gallery : [];
    const gallery = galleryRaw
      .map((g, j) => {
        const ref = imageRef(g);
        if (!ref && g) {
          issues.push({
            path: `${at}.gallery[${j}]`,
            message: "不是合法的相册图片或视频路径，已忽略",
            level: "warning",
          });
        }
        return ref;
      })
      .filter((g): g is string => Boolean(g))
      .slice(0, 20);
    if (galleryRaw.length > 20) {
      issues.push({
        path: `${at}.gallery`,
        message: `相册图片和视频合计最多 20 项，超出部分已丢弃`,
        level: "warning",
      });
    }

    // 演示 / 购买链接 / 视频
    const demoUrl = httpUrl(p.demoUrl);
    if (p.demoUrl && !demoUrl) {
      issues.push({
        path: `${at}.demoUrl`,
        message: "演示地址必须是 http/https，已忽略",
        level: "warning",
      });
    }
    const purchaseUrl = httpUrl(p.purchaseUrl);
    if (p.purchaseUrl && !purchaseUrl) {
      issues.push({
        path: `${at}.purchaseUrl`,
        message: "购买链接必须是 http/https，已忽略",
        level: "warning",
      });
    }
    const videoId = asStr(p.videoId).trim() || null;

    // 状态
    let status: "published" | "draft" = "published";
    if (p.status !== undefined && p.status !== null && p.status !== "") {
      if (p.status === "draft") status = "draft";
      else if (p.status === "published") status = "published";
      else
        issues.push({
          path: `${at}.status`,
          message: `未知状态「${asStr(p.status)}」，已按 published 处理`,
          level: "warning",
        });
    }

    // 更新时间：非法则忽略（入库时回落到今天）
    const updatedAt = isoDate(p.updatedAt);
    if (p.updatedAt && !updatedAt) {
      issues.push({
        path: `${at}.updatedAt`,
        message: "更新时间格式应为 YYYY-MM-DD，已忽略",
        level: "warning",
      });
    }

    // 交付内容（整块可选）
    let delivery: ProjectPackageDelivery | undefined;
    if (p.delivery !== undefined && p.delivery !== null) {
      if (!isObj(p.delivery)) {
        issues.push({
          path: `${at}.delivery`,
          message: "delivery 必须是对象，已忽略",
          level: "warning",
        });
      } else {
        const d = p.delivery;
        const file = deliveryFileRef(d.file);
        if (d.file && !file) {
          issues.push({
            path: `${at}.delivery.file`,
            message: "交付文件路径必须以 delivery/ 开头且不能包含 ..，已忽略",
            level: "warning",
          });
        }
        const url = httpUrl(d.url);
        if (d.url && !url) {
          issues.push({
            path: `${at}.delivery.url`,
            message: "交付地址必须是 http/https，已忽略",
            level: "warning",
          });
        }
        const normFiles = normalizeDeliveryFiles(d.files, file);
        const normLinks = normalizeDeliveryLinks(
          d.links,
          url,
          asStr(d.code).trim() || null
        );
        delivery = {
          file: normFiles[0]?.path ?? file ?? undefined,
          url: normLinks[0]?.url ?? url ?? undefined,
          code: normLinks[0]?.code ?? (asStr(d.code).trim() || undefined),
          note: asStr(d.note).trim() || undefined,
          ...(normFiles.length > 0 ? { files: normFiles } : {}),
          ...(normLinks.length > 0 ? { links: normLinks } : {}),
          expireDays: expireDays(d.expireDays),
          maxDownloads: clampInt(d.maxDownloads, 0),
        };
      }
    }

    // 详情模块
    let detail: Partial<ProjectDetail> | undefined;
    if (p.detail !== undefined && p.detail !== null) {
      if (!isObj(p.detail)) {
        issues.push({
          path: `${at}.detail`,
          message: "detail 必须是对象，已忽略",
          level: "warning",
        });
      } else {
        if (p.detail.difficulty !== undefined && p.detail.difficulty !== null) {
          const diff = toDifficulty(p.detail.difficulty);
          if (!diff) {
            issues.push({
              path: `${at}.detail.difficulty`,
              message: `难度必须是 ${DIFFICULTY_LEVELS.join(" / ")} 之一，已忽略`,
              level: "warning",
            });
          }
        }
        // 交给 normalizeDetail 做一次统一容错，保证与库内结构完全同构
        detail = normalizeDetail(p.detail);
      }
    }

    projects.push({
      sourceId: asStr(p.sourceId).trim() || undefined,
      slug: asStr(p.slug).trim() || slugify(safeTitle),
      title: safeTitle,
      summary: asStr(p.summary).slice(0, 5000),
      category,
      tags: strList(p.tags).slice(0, 30),
      price: asStr(p.price).trim() || undefined,
      sortOrder: clampInt(p.sortOrder, 0),
      cover: cover ?? undefined,
      gallery,
      videoId: videoId ?? undefined,
      demoUrl: demoUrl ?? undefined,
      purchaseUrl: purchaseUrl ?? undefined,
      status,
      updatedAt: updatedAt ?? undefined,
      delivery,
      detail,
    });
  });

  if (projects.length === 0) {
    return {
      ok: false,
      issues: [
        ...issues,
        {
          path: "$.projects",
          message: "没有任何可导入项目（可能全部缺少标题）",
          level: "error",
        },
      ],
    };
  }

  // 汇总项目内出现但词表没有的标签 / 分类，供导入时自动补建
  const usedTags = new Set<string>();
  for (const p of projects) for (const t of p.tags ?? []) usedTags.add(t);
  const missingTags = [...usedTags].filter((t) => !tags.includes(t));
  if (missingTags.length > 0) {
    issues.push({
      path: "$.tags",
      message: `以下标签不在顶层词表中，导入时自动补建：${missingTags.join("、")}`,
      level: "warning",
    });
  }

  const usedCategories = new Set(projects.map((p) => p.category ?? "featured"));
  const missingCategories = [...usedCategories].filter(
    (c) => !knownCategories.has(c)
  );
  if (missingCategories.length > 0 && knownCategories.size > 0) {
    issues.push({
      path: "$.categories",
      message: `以下分类不在顶层词表中，导入时自动补建：${missingCategories.join("、")}`,
      level: "warning",
    });
  }

  return {
    ok: true,
    data: {
      schemaVersion,
      exportedAt: asStr(raw.exportedAt).trim() || undefined,
      site: isObj(raw.site)
        ? {
            name: asStr(raw.site.name).trim() || undefined,
            baseUrl: asStr(raw.site.baseUrl).trim() || undefined,
          }
        : undefined,
      categories,
      tags,
      projects,
    },
    issues,
  };
}