import { getDb } from "./db";

export type CategoryRow = {
  slug: string;
  label: string;
  sort: number;
};

const FALLBACK: CategoryRow[] = [
  { slug: "featured", label: "精选", sort: 1 },
  { slug: "custom", label: "定制", sort: 2 },
];

export function getCategories(): CategoryRow[] {
  try {
    const rows = getDb()
      .prepare("SELECT slug, label, sort FROM categories ORDER BY sort ASC, slug ASC")
      .all() as CategoryRow[];
    if (rows.length > 0) return rows;
  } catch {
    // 未初始化时回退到内置分类
  }
  return FALLBACK;
}

export function categoryLabel(slug: string): string {
  return getCategories().find((c) => c.slug === slug)?.label ?? slug;
}

// slug -> 中文名映射，供卡片等组件一次性传递（避免每个卡片都查库）
export function getCategoryLabels(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of getCategories()) out[c.slug] = c.label;
  return out;
}

export function createCategory(
  slug: string,
  label: string
): { ok: boolean; error?: string } {
  const s = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  const l = label.trim();
  if (!s) return { ok: false, error: "分类标识只能包含字母、数字与连字符" };
  if (!l) return { ok: false, error: "分类名称不能为空" };
  if (l.length > 20) return { ok: false, error: "分类名称不能超过 20 个字符" };

  const db = getDb();
  if (db.prepare("SELECT slug FROM categories WHERE slug = ?").get(s)) {
    return { ok: false, error: "分类标识已存在" };
  }

  const maxSort =
    (
      db.prepare("SELECT COALESCE(MAX(sort), 0) AS m FROM categories").get() as {
        m: number;
      }
    ).m + 1;

  db.prepare("INSERT INTO categories (slug, label, sort) VALUES (?, ?, ?)").run(
    s,
    l,
    maxSort
  );
  return { ok: true };
}

export function updateCategory(
  slug: string,
  label: string
): { ok: boolean; error?: string } {
  const l = label.trim();
  if (!l) return { ok: false, error: "分类名称不能为空" };
  if (l.length > 20) return { ok: false, error: "分类名称不能超过 20 个字符" };

  const db = getDb();
  const existing = db
    .prepare("SELECT slug FROM categories WHERE slug = ?")
    .get(slug);
  if (!existing) return { ok: false, error: "分类不存在" };

  db.prepare("UPDATE categories SET label = ? WHERE slug = ?").run(l, slug);
  return { ok: true };
}

// 删除分类：若仍有项目在用则拒绝，避免产生孤儿分类
export function deleteCategory(slug: string): { ok: boolean; error?: string } {
  const db = getDb();
  const used = (
    db
      .prepare("SELECT COUNT(*) AS c FROM projects WHERE category = ? AND deleted_at IS NULL")
      .get(slug) as { c: number }
  ).c;
  if (used > 0) {
    return { ok: false, error: `还有 ${used} 个项目在使用该分类，请先修改这些项目` };
  }
  if (getCategories().length <= 1) {
    return { ok: false, error: "至少保留一个分类" };
  }
  db.prepare("DELETE FROM categories WHERE slug = ?").run(slug);
  return { ok: true };
}
