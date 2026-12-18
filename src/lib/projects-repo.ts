// 项目管理域数据访问层（Repository）：收拢项目 CRUD、批量操作、回收站、彻底删除与更新日志 SQL，
// 解除后台 API 路由对 SQLite 的直接耦合，并复用共享资源安全的磁盘清理逻辑。

import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { getDeliveryDir, getStorageRoot } from "@/lib/storage-paths";
import { normalizeDetail } from "@/lib/detail";
import { normalizeDeliveryFiles, normalizeDeliveryLinks } from "@/lib/delivery";
import type { ParsedProject } from "@/lib/project-input";

function parseJsonArray(v: unknown): string[] {
  try {
    const arr = JSON.parse(String(v || "[]"));
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function listAdminProjects(isTrash: boolean) {
  const db = getDb();
  const whereClause = isTrash
    ? "WHERE p.deleted_at IS NOT NULL"
    : "WHERE p.deleted_at IS NULL";
  const orderClause = isTrash
    ? "ORDER BY p.deleted_at DESC"
    : "ORDER BY p.sort_order DESC, p.updated_at DESC";

  const rows = db
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(*) FROM redeem_codes rc
                WHERE rc.project_id = p.id
                  AND rc.status = 'unused'
                  AND rc.issued_order_no IS NULL
                  AND (rc.expires_at IS NULL OR rc.expires_at > datetime('now','localtime'))) AS unused_codes_count,
              (SELECT COUNT(*) FROM access_grants g
                WHERE g.project_id = p.id
                  AND g.revoked = 0
                  AND (g.expires_at IS NULL OR g.expires_at > datetime('now','localtime'))
                  AND NOT (
                    g.max_downloads > 0 AND (
                      EXISTS (
                        SELECT 1 FROM grant_item_downloads gid
                         WHERE gid.grant_id = g.id AND gid.download_count >= g.max_downloads
                      )
                      OR (
                        NOT EXISTS (SELECT 1 FROM grant_item_downloads gid0 WHERE gid0.grant_id = g.id)
                        AND g.download_count >= g.max_downloads
                      )
                    )
                  )) AS active_grants_count
         FROM projects p
        ${whereClause}
        ${orderClause}`
    )
    .all() as Array<Record<string, unknown>>;

  const trashCount = (
    db
      .prepare("SELECT COUNT(*) AS c FROM projects WHERE deleted_at IS NOT NULL")
      .get() as { c: number }
  ).c;

  const projects = rows.map((r) => ({
    ...r,
    tags: parseJsonArray(r.tags),
    gallery: parseJsonArray(r.gallery),
    detail: normalizeDetail(r.detail),
    delivery_files: normalizeDeliveryFiles(
      r.delivery_files,
      typeof r.delivery_file === "string" ? r.delivery_file : null
    ),
    delivery_links: normalizeDeliveryLinks(
      r.delivery_links,
      typeof r.delivery_url === "string" ? r.delivery_url : null,
      typeof r.delivery_code === "string" ? r.delivery_code : null
    ),
  }));

  return { projects, trashCount };
}

export function createProject(id: string, d: ParsedProject): boolean {
  try {
    getDb()
      .prepare(
        `INSERT INTO projects
          (id, title, summary, cover, tags, category, views, price, promo_price, promo_ends_at, sort_order, video_id, status, updated_at,
           delivery_url, delivery_code, delivery_note, delivery_file, delivery_files, delivery_links,
           delivery_expire_days, delivery_max_downloads, demo_url, purchase_url, gallery, detail)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        d.title,
        d.summary,
        d.cover,
        d.tags,
        d.category,
        d.price,
        d.promoPrice,
        d.promoEndsAt,
        d.sortOrder,
        d.videoId,
        d.status,
        d.updatedAt,
        d.deliveryUrl,
        d.deliveryCode,
        d.deliveryNote,
        d.deliveryFile,
        d.deliveryFiles,
        d.deliveryLinks,
        d.deliveryExpireDays,
        d.deliveryMaxDownloads,
        d.demoUrl,
        d.purchaseUrl,
        d.gallery,
        d.detail
      );
    return true;
  } catch {
    return false;
  }
}

export function findProjectMeta(id: string) {
  return getDb()
    .prepare(
      "SELECT id, title, status, delivery_file, delivery_files, deleted_at FROM projects WHERE id = ?"
    )
    .get(id) as
    | {
        id: string;
        title: string;
        status: string;
        delivery_file: string | null;
        delivery_files: string | null;
        deleted_at: string | null;
      }
    | undefined;
}

export function updateProject(id: string, d: ParsedProject): void {
  getDb()
    .prepare(
      `UPDATE projects SET
        title = ?, summary = ?, cover = ?, tags = ?, category = ?,
        price = ?, promo_price = ?, promo_ends_at = ?, sort_order = ?, video_id = ?, status = ?, updated_at = ?,
        delivery_url = ?, delivery_code = ?, delivery_note = ?, delivery_file = ?,
        delivery_files = ?, delivery_links = ?,
        delivery_expire_days = ?, delivery_max_downloads = ?,
        demo_url = ?, purchase_url = ?, gallery = ?, detail = ?
       WHERE id = ?`
    )
    .run(
      d.title,
      d.summary,
      d.cover,
      d.tags,
      d.category,
      d.price,
      d.promoPrice,
      d.promoEndsAt,
      d.sortOrder,
      d.videoId,
      d.status,
      d.updatedAt,
      d.deliveryUrl,
      d.deliveryCode,
      d.deliveryNote,
      d.deliveryFile,
      d.deliveryFiles,
      d.deliveryLinks,
      d.deliveryExpireDays,
      d.deliveryMaxDownloads,
      d.demoUrl,
      d.purchaseUrl,
      d.gallery,
      d.detail,
      id
    );
}

export function setProjectStatus(id: string, status: "published" | "draft"): void {
  getDb().prepare("UPDATE projects SET status = ? WHERE id = ?").run(status, id);
}

export function restoreProject(id: string): void {
  getDb()
    .prepare("UPDATE projects SET deleted_at = NULL, status = 'draft' WHERE id = ?")
    .run(id);
}

export function trashProject(id: string): void {
  getDb()
    .prepare(
      "UPDATE projects SET deleted_at = datetime('now','localtime'), status = 'draft' WHERE id = ?"
    )
    .run(id);
}

/** 清理已无任何项目引用的专属交付文件与空目录（保留 delivery/shared/） */
function cleanupUnreferencedDeliveryFiles(
  candidateFiles: Iterable<string>,
  projectIds: string[]
): void {
  const candidates = Array.from(new Set(candidateFiles));
  if (candidates.length === 0) return;

  const db = getDb();
  const storageRoot = getStorageRoot();
  const deliveryRoot = getDeliveryDir();

  const otherRows = db
    .prepare("SELECT delivery_file, delivery_files FROM projects")
    .all() as Array<{
    delivery_file: string | null;
    delivery_files: string | null;
  }>;
  const stillUsed = new Set<string>();
  for (const o of otherRows) {
    for (const f of normalizeDeliveryFiles(o.delivery_files, o.delivery_file)) {
      stillUsed.add(f.path);
    }
  }

  for (const relPath of candidates) {
    if (stillUsed.has(relPath)) continue;
    if (relPath.startsWith("delivery/shared/")) continue;
    const fileAbs = path.resolve(storageRoot, relPath);
    const rel = path.relative(deliveryRoot, fileAbs);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
      try {
        fs.rmSync(/*turbopackIgnore: true*/ fileAbs, { force: true });
      } catch (e) {
        console.error("[cleanup] 交付文件删除失败", fileAbs, e);
      }
    }
  }

  for (const pid of projectIds) {
    const projDir = path.join(deliveryRoot, pid);
    try {
      if (
        fs.existsSync(/*turbopackIgnore: true*/ projDir) &&
        fs.readdirSync(/*turbopackIgnore: true*/ projDir).length === 0
      ) {
        fs.rmdirSync(/*turbopackIgnore: true*/ projDir);
      }
    } catch {
      // ignore
    }
  }
}

/** 彻底删除指定项目（事务撤销凭证 + 删关联记录 + 清理未引用的专属磁盘文件） */
export function purgeProjects(
  ids: string[],
  opts: { onlyTrashed?: boolean } = {}
): Array<{ id: string; title: string }> {
  if (ids.length === 0) return [];
  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  const whereTrash = opts.onlyTrashed ? "AND deleted_at IS NOT NULL" : "";
  const targetRows = db
    .prepare(
      `SELECT id, title, delivery_file, delivery_files
         FROM projects
        WHERE id IN (${placeholders}) ${whereTrash}`
    )
    .all(...ids) as Array<{
    id: string;
    title: string;
    delivery_file: string | null;
    delivery_files: string | null;
  }>;

  if (targetRows.length === 0) return [];

  const targetIds = targetRows.map((r) => r.id);
  const tp = targetIds.map(() => "?").join(",");
  const candidateFiles = new Set<string>();
  for (const row of targetRows) {
    for (const f of normalizeDeliveryFiles(row.delivery_files, row.delivery_file)) {
      candidateFiles.add(f.path);
    }
  }

  db.transaction(() => {
    db.prepare(`UPDATE access_grants SET revoked = 1 WHERE project_id IN (${tp})`).run(...targetIds);
    db.prepare(`DELETE FROM redeem_codes WHERE project_id IN (${tp})`).run(...targetIds);
    db.prepare(`DELETE FROM project_changelogs WHERE project_id IN (${tp})`).run(...targetIds);
    db.prepare(`DELETE FROM user_favorites WHERE project_id IN (${tp})`).run(...targetIds);
    db.prepare(`DELETE FROM grant_renewal_requests WHERE project_id IN (${tp})`).run(...targetIds);
    db.prepare(`DELETE FROM project_reviews WHERE project_id IN (${tp})`).run(...targetIds);
    db.prepare(`DELETE FROM delivery_issue_reports WHERE project_id IN (${tp})`).run(...targetIds);
    db.prepare(`DELETE FROM projects WHERE id IN (${tp}) ${whereTrash}`).run(...targetIds);
  })();

  cleanupUnreferencedDeliveryFiles(candidateFiles, targetIds);
  return targetRows.map((r) => ({ id: r.id, title: r.title }));
}

export function bulkUpdateStatus(ids: string[], status: "published" | "draft"): number {
  const placeholders = ids.map(() => "?").join(",");
  return getDb()
    .prepare(`UPDATE projects SET status = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`)
    .run(status, ...ids).changes;
}

export function bulkUpdatePrice(ids: string[], price: string | null): number {
  const placeholders = ids.map(() => "?").join(",");
  return getDb()
    .prepare(`UPDATE projects SET price = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`)
    .run(price, ...ids).changes;
}

export function bulkUpdateDeliveryLimits(
  ids: string[],
  expireDays: number,
  maxDownloads: number
): number {
  const placeholders = ids.map(() => "?").join(",");
  return getDb()
    .prepare(
      `UPDATE projects
          SET delivery_expire_days = ?, delivery_max_downloads = ?
        WHERE id IN (${placeholders}) AND deleted_at IS NULL`
    )
    .run(expireDays, maxDownloads, ...ids).changes;
}

export function bulkUpdatePublishAt(ids: string[], publishAt: string | null): number {
  const placeholders = ids.map(() => "?").join(",");
  return getDb()
    .prepare(
      `UPDATE projects SET publish_at = ?, status = 'published' WHERE id IN (${placeholders}) AND deleted_at IS NULL`
    )
    .run(publishAt, ...ids).changes;
}

export function bulkUpdateCategory(ids: string[], category: string): number {
  const placeholders = ids.map(() => "?").join(",");
  return getDb()
    .prepare(`UPDATE projects SET category = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`)
    .run(category, ...ids).changes;
}

export function bulkRestoreProjects(ids: string[]): number {
  const placeholders = ids.map(() => "?").join(",");
  return getDb()
    .prepare(
      `UPDATE projects SET deleted_at = NULL, status = 'draft' WHERE id IN (${placeholders}) AND deleted_at IS NOT NULL`
    )
    .run(...ids).changes;
}

// ---------- 更新日志 ----------

export function listProjectChangelogs(projectId: string) {
  return getDb()
    .prepare(
      `SELECT id, project_id, version, content, notified_count, created_at
         FROM project_changelogs
        WHERE project_id = ?
        ORDER BY id DESC`
    )
    .all(projectId);
}

export function createProjectChangelog(
  projectId: string,
  version: string,
  content: string
): number {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const info = db
    .prepare("INSERT INTO project_changelogs (project_id, version, content) VALUES (?, ?, ?)")
    .run(projectId, version, content);
  db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(today, projectId);
  return Number(info.lastInsertRowid);
}

export function listProjectBuyerEmails(projectId: string): string[] {
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT LOWER(COALESCE(u.email, g.email)) AS email
         FROM access_grants g
         LEFT JOIN users u ON u.id = g.user_id
        WHERE g.project_id = ?
          AND g.revoked = 0
          AND COALESCE(u.email, g.email) IS NOT NULL
          AND COALESCE(u.email, g.email) != ''`
    )
    .all(projectId) as Array<{ email: string }>;
  return rows.map((r) => r.email).filter(Boolean);
}

export function setChangelogNotifiedCount(changelogId: number, count: number): void {
  getDb()
    .prepare("UPDATE project_changelogs SET notified_count = ? WHERE id = ?")
    .run(count, changelogId);
}

export function deleteProjectChangelog(projectId: string, logId: number): void {
  getDb()
    .prepare("DELETE FROM project_changelogs WHERE id = ? AND project_id = ?")
    .run(logId, projectId);
}
