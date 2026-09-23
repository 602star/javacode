import { getDb } from "./db";
import { TECH_TAGS } from "./constants";

export type TagRow = {
  id: number;
  name: string;
  sort: number;
  created_at: string;
};

export type TagWithCount = TagRow & { project_count: number };

// 前台筛选用：按 sort 升序，只返回有项目在用的标签？——
// 这里返回全部标签（含未使用的），便于后台维护与前台预留展示。
export function getTags(): string[] {
  try {
    const rows = getDb()
      .prepare("SELECT name FROM tags ORDER BY sort ASC, id ASC")
      .all() as Array<{ name: string }>;
    const list = rows.map((r) => r.name);
    if (list.length > 0) return list;
  } catch {
    // 未初始化时回退到内置常量
  }
  return TECH_TAGS.filter((t) => t !== "全部");
}

export function listTagsWithCount(): TagWithCount[] {
  return getDb()
    .prepare(
      // 用 json_each 精确匹配标签，替代 LIKE '%"name"%'：
      // LIKE 无法走索引，且标签名含 % 或 _ 时会误命中。
      `SELECT t.*, (
         SELECT COUNT(*) FROM projects p
          WHERE EXISTS (SELECT 1 FROM json_each(p.tags) je WHERE je.value = t.name)
       ) AS project_count
       FROM tags t
       ORDER BY t.sort ASC, t.id ASC`
    )
    .all() as TagWithCount[];
}

export function createTag(name: string): { ok: boolean; error?: string } {
  const n = name.trim();
  if (!n) return { ok: false, error: "标签名不能为空" };
  if (n.length > 30) return { ok: false, error: "标签名不能超过 30 个字符" };
  if (n === "全部") return { ok: false, error: "「全部」为筛选占位，不能作为标签" };

  const db = getDb();
  const exists = db.prepare("SELECT id FROM tags WHERE name = ?").get(n);
  if (exists) return { ok: false, error: "标签已存在" };

  const maxSort =
    (
      db.prepare("SELECT COALESCE(MAX(sort), -1) AS m FROM tags").get() as {
        m: number;
      }
    ).m + 1;

  db.prepare("INSERT INTO tags (name, sort) VALUES (?, ?)").run(n, maxSort);
  return { ok: true };
}

export function updateTag(id: number, name: string): { ok: boolean; error?: string } {
  const n = name.trim();
  if (!n) return { ok: false, error: "标签名不能为空" };
  if (n.length > 30) return { ok: false, error: "标签名不能超过 30 个字符" };

  const db = getDb();
  const current = db.prepare("SELECT name FROM tags WHERE id = ?").get(id) as
    | { name: string }
    | undefined;
  if (!current) return { ok: false, error: "标签不存在" };

  const clash = db
    .prepare("SELECT id FROM tags WHERE name = ? AND id <> ?")
    .get(n, id);
  if (clash) return { ok: false, error: "标签已存在" };

  // 同步更新所有项目 tags 数组里的旧名称，避免项目与标签脱节
  const tx = db.transaction(() => {
    db.prepare("UPDATE tags SET name = ? WHERE id = ?").run(n, id);
    if (current.name !== n) {
      const projects = db
        .prepare("SELECT id, tags FROM projects")
        .all() as Array<{ id: string; tags: string }>;
      const update = db.prepare("UPDATE projects SET tags = ? WHERE id = ?");
      for (const p of projects) {
        let arr: string[] = [];
        try {
          arr = JSON.parse(p.tags || "[]");
        } catch {
          continue;
        }
        if (!Array.isArray(arr) || !arr.includes(current.name)) continue;
        const next = Array.from(
          new Set(arr.map((t) => (t === current.name ? n : t)))
        );
        update.run(JSON.stringify(next), p.id);
      }
    }
  });
  tx();
  return { ok: true };
}

export function deleteTag(id: number): boolean {
  return getDb().prepare("DELETE FROM tags WHERE id = ?").run(id).changes > 0;
}
