// 项目导入：JSON 包 -> 数据库（**只新建，绝不覆盖**）。
//
// 语义（用户确认）：导入即新建。
//   - 新项目才导入，导入后只会小幅修改，所以合并 / 替换都无意义且危险
//   - sourceId / slug 仅用于对照与追溯，不作为主键；主键由后端生成，绝不冲突
//   - 整个批量导入包在一个事务里：任一致命错误则整批回滚，不留半成品

import { randomBytes } from "node:crypto";
import { getDb } from "./db";
import { createCategory } from "./categories";
import { createTag } from "./tags";
import { detailToColumn } from "./detail";
import {
  deliveryFilesToColumn,
  deliveryLinksToColumn,
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
} from "./delivery";
import {
  validateProjectPackage,
  type Issue,
  type ProjectPackageItem,
} from "./project-package";

export type ImportItemResult = {
  index: number;
  title: string;
  id?: string; // 成功后生成的数据库 id
  ok: boolean;
  error?: string;
};

export type ImportReport = {
  ok: boolean;
  /** 部分成功：有项目写入成功、同时也有项目失败（导入即新建，不回滚已成功项） */
  partial: boolean;
  created: number;
  failed: number;
  items: ImportItemResult[];
  issues: Issue[]; // 校验阶段的路径级问题（error / warning）
  createdCategories: string[];
  createdTags: string[];
  error?: string; // 致命错误（结构非法等）
};

// 生成不与现有记录冲突的主键。
// 仅靠 Date.now() 时，同一毫秒内的两个导入请求会各自读到相同的 existingIds
// 而生成同一个 id，第二个 INSERT 抛 UNIQUE 约束失败（导入报告出现莫名单条失败）。
// 追加随机后缀把碰撞概率降到可忽略。
function makeId(existing: Set<string>): string {
  const base = Date.now();
  let id = `${base}-${randomBytes(3).toString("hex")}`;
  let n = 0;
  while (existing.has(id)) {
    n += 1;
    id = `${base}-${randomBytes(3).toString("hex")}-${n}`;
  }
  existing.add(id);
  return id;
}

// 交付文件路径合法性（与 project-input.ts / 项目包校验保持一致）
function normalizeDeliveryFile(v?: string): string | null {
  if (!v) return null;
  const s = v.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!s.startsWith("delivery/") || s.includes("..")) return null;
  return s;
}

export function importProjectPackage(
  raw: unknown,
  opts?: { autoCreateTaxonomy?: boolean }
): ImportReport {
  const autoCreateTaxonomy = opts?.autoCreateTaxonomy !== false;

  const validated = validateProjectPackage(raw);
  if (!validated.ok) {
    return {
      ok: false,
      partial: false,
      created: 0,
      failed: 0,
      items: [],
      issues: validated.issues,
      createdCategories: [],
      createdTags: [],
      error: "导入包结构不合法，未做任何修改",
    };
  }

  const pkg = validated.data;
  const db = getDb();

  const createdCategories: string[] = [];
  const createdTags: string[] = [];
  const items: ImportItemResult[] = [];

  // 事务内一次性完成词表补建 + 项目写入：失败自动回滚
  const tx = db.transaction(() => {
    // 1) 补齐分类 / 标签词表，保证项目引用的取值都存在
    if (autoCreateTaxonomy) {
      for (const c of pkg.categories) {
        const exists = db
          .prepare("SELECT slug FROM categories WHERE slug = ?")
          .get(c.slug);
        if (!exists) {
          const r = createCategory(c.slug, c.label);
          if (r.ok) createdCategories.push(c.slug);
        }
      }
      for (const t of pkg.tags) {
        const exists = db.prepare("SELECT id FROM tags WHERE name = ?").get(t);
        if (!exists) {
          const r = createTag(t);
          if (r.ok) createdTags.push(t);
        }
      }
    }

    // 2) 项目自身引用的分类 / 标签也确保存在（顶层词表可能漏配）
    for (const p of pkg.projects) {
      const slug = p.category ?? "featured";
      if (autoCreateTaxonomy) {
        const exists = db
          .prepare("SELECT slug FROM categories WHERE slug = ?")
          .get(slug);
        if (!exists) {
          // 词表里没有名称时用 slug 兜底，保证不因缺 label 而失败
          const known = pkg.categories.find((c) => c.slug === slug);
          const r = createCategory(slug, known?.label ?? slug);
          if (r.ok) createdCategories.push(slug);
        }
        for (const t of p.tags ?? []) {
          const has = db.prepare("SELECT id FROM tags WHERE name = ?").get(t);
          if (!has) {
            const r = createTag(t);
            if (r.ok) createdTags.push(t);
          }
        }
      }
    }

    // 3) 逐项写入。逐项 try/catch：单项失败不影响整批（除非触发事务级异常）
    const existingIds = new Set(
      (
        db.prepare("SELECT id FROM projects").all() as Array<{ id: string }>
      ).map((r) => r.id)
    );

    const insert = db.prepare(
      `INSERT INTO projects
        (id, title, summary, cover, tags, category, views, price, sort_order, video_id, status, updated_at,
         delivery_url, delivery_code, delivery_note, delivery_file, delivery_files, delivery_links,
         delivery_expire_days, delivery_max_downloads, demo_url, purchase_url, gallery, detail)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    pkg.projects.forEach((p: ProjectPackageItem, i: number) => {
      const id = makeId(existingIds);
      const normFiles = normalizeDeliveryFiles(
        p.delivery?.files,
        normalizeDeliveryFile(p.delivery?.file)
      );
      const normLinks = normalizeDeliveryLinks(
        p.delivery?.links,
        p.delivery?.url ?? null,
        p.delivery?.code ?? null
      );
      try {
        insert.run(
          id,
          p.title,
          p.summary ?? "",
          p.cover ?? null,
          JSON.stringify(p.tags ?? []),
          p.category ?? "featured",
          p.price ?? null,
          p.sortOrder ?? 0,
          p.videoId ?? null,
          p.status ?? "published",
          p.updatedAt ?? new Date().toISOString().slice(0, 10),
          normLinks[0]?.url ?? p.delivery?.url ?? null,
          normLinks[0]?.code ?? p.delivery?.code ?? null,
          p.delivery?.note ?? null,
          normFiles[0]?.path ?? normalizeDeliveryFile(p.delivery?.file),
          deliveryFilesToColumn(normFiles),
          deliveryLinksToColumn(normLinks),
          p.delivery?.expireDays ?? 0,
          p.delivery?.maxDownloads ?? 0,
          p.demoUrl ?? null,
          p.purchaseUrl ?? null,
          JSON.stringify(p.gallery ?? []),
          detailToColumn(p.detail)
        );
        items.push({ index: i, title: p.title, id, ok: true });
      } catch (e) {
        items.push({
          index: i,
          title: p.title,
          ok: false,
          error: e instanceof Error ? e.message : "写入失败",
        });
      }
    });
  });

  try {
    tx();
  } catch (e) {
    return {
      ok: false,
      partial: false,
      created: 0,
      failed: pkg.projects.length,
      items,
      issues: validated.issues,
      createdCategories: [],
      createdTags: [],
      error: `导入失败已回滚：${e instanceof Error ? e.message : "未知错误"}`,
    };
  }

  const created = items.filter((r) => r.ok).length;
  const failed = items.length - created;

  return {
    // ok 表示「整批全部成功」；部分成功用 partial 明确区分，
    // 避免前端把「已写入 3 个」误读为「完全失败」。
    ok: failed === 0,
    partial: failed > 0 && created > 0,
    created,
    failed,
    items,
    issues: validated.issues,
    createdCategories,
    createdTags,
  };
}