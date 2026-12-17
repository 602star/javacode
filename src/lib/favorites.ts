import { getDb } from "./db";
import { PUBLIC_PUBLISHED_WHERE } from "./projects";

const PUBLIC_PUBLISHED_WHERE_P = PUBLIC_PUBLISHED_WHERE.replace(
  /\b(status|deleted_at|publish_at)\b/g,
  "p.$1"
);

export type FavoriteProjectRow = {
  project_id: string;
  created_at: string;
  title: string;
  summary: string;
  cover: string | null;
  price: string | null;
  category: string;
  updated_at: string;
};

export function isProjectFavorited(userId: number, projectId: string): boolean {
  const row = getDb()
    .prepare(
      "SELECT 1 AS ok FROM user_favorites WHERE user_id = ? AND project_id = ?"
    )
    .get(userId, projectId);
  return Boolean(row);
}

export function toggleFavorite(
  userId: number,
  projectId: string
): { favorited: boolean } {
  const db = getDb();
  const exists = isProjectFavorited(userId, projectId);
  if (exists) {
    db.prepare(
      "DELETE FROM user_favorites WHERE user_id = ? AND project_id = ?"
    ).run(userId, projectId);
    return { favorited: false };
  }
  db.prepare(
    "INSERT OR IGNORE INTO user_favorites (user_id, project_id) VALUES (?, ?)"
  ).run(userId, projectId);
  return { favorited: true };
}

export function listFavoriteProjects(userId: number): FavoriteProjectRow[] {
  return getDb()
    .prepare(
      `SELECT f.project_id, f.created_at,
              p.title, p.summary, p.cover, p.price, p.category, p.updated_at
         FROM user_favorites f
         JOIN projects p ON p.id = f.project_id
        WHERE f.user_id = ? AND ${PUBLIC_PUBLISHED_WHERE_P}
        ORDER BY f.created_at DESC`
    )
    .all(userId) as FavoriteProjectRow[];
}
