import { getDb } from "./db";
import { PUBLIC_PUBLISHED_WHERE } from "./projects";

export type BundleProjectItem = {
  id: string;
  title: string;
  cover: string | null;
  price: string | null;
  status: string;
  deleted_at: string | null;
};

export type ProjectBundle = {
  id: number;
  title: string;
  subtitle: string | null;
  badge: string | null;
  projectIds: string[];
  projects: BundleProjectItem[];
  price: string;
  originalPrice: string | null;
  computedOriginalPrice: string | null;
  savingsAmount: number;
  purchaseUrl: string | null;
  sortOrder: number;
  enabled: boolean;
  codeStock: number;
  createdAt: string;
  updatedAt: string;
};

type RawBundleRow = {
  id: number;
  title: string;
  subtitle: string | null;
  badge: string | null;
  project_ids: string;
  price: string;
  original_price: string | null;
  purchase_url: string | null;
  sort_order: number;
  enabled: number;
  created_at: string;
  updated_at: string;
};

export function parsePriceNumber(price?: string | null): number {
  if (!price) return 0;
  const n = Number(String(price).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function parseIds(raw: string): string[] {
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return Array.from(
      new Set(arr.map((x) => String(x ?? "").trim()).filter(Boolean))
    );
  } catch {
    return [];
  }
}

function normalizeUrl(raw?: string | null): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s.slice(0, 500);
  return null;
}

function canonicalKey(ids: string[]): string {
  return [...ids].sort().join("|");
}

export function listBundles(options?: { onlyEnabled?: boolean }): ProjectBundle[] {
  const db = getDb();
  const onlyEnabled = Boolean(options?.onlyEnabled);

  const rows = db
    .prepare(
      `SELECT id, title, subtitle, badge, project_ids, price, original_price,
              purchase_url, sort_order, enabled, created_at, updated_at
         FROM project_bundles
        ${onlyEnabled ? "WHERE enabled = 1" : ""}
        ORDER BY sort_order DESC, id DESC`
    )
    .all() as RawBundleRow[];

  if (rows.length === 0) return [];

  const allIds = Array.from(new Set(rows.flatMap((r) => parseIds(r.project_ids))));
  const projMap = new Map<string, BundleProjectItem>();
  if (allIds.length > 0) {
    const placeholders = allIds.map(() => "?").join(",");
    const projSql = onlyEnabled
      ? `SELECT id, title, cover, price, status, deleted_at
           FROM projects
          WHERE id IN (${placeholders}) AND ${PUBLIC_PUBLISHED_WHERE}`
      : `SELECT id, title, cover, price, status, deleted_at
           FROM projects
          WHERE id IN (${placeholders})`;
    const pRows = db.prepare(projSql).all(...allIds) as BundleProjectItem[];
    for (const p of pRows) projMap.set(p.id, p);
  }

  // 统计每个项目集合对应的未发卡可用套餐码库存（后台列表用）
  const stockByKey = new Map<string, number>();
  if (!onlyEnabled) {
    const codeRows = db
      .prepare(
        `SELECT bundle_project_ids
           FROM redeem_codes
          WHERE code_type = 'bundle'
            AND status = 'unused'
            AND issued_order_no IS NULL
            AND (expires_at IS NULL OR expires_at > datetime('now','localtime'))`
      )
      .all() as Array<{ bundle_project_ids: string | null }>;
    for (const cr of codeRows) {
      if (!cr.bundle_project_ids) continue;
      const k = canonicalKey(parseIds(cr.bundle_project_ids));
      stockByKey.set(k, (stockByKey.get(k) ?? 0) + 1);
    }
  }

  const out: ProjectBundle[] = [];
  for (const r of rows) {
    const ids = parseIds(r.project_ids);
    const projects = ids
      .map((id) => projMap.get(id))
      .filter((p): p is BundleProjectItem => Boolean(p));

    // 前台仅展示至少包含 2 个有效上架项目的套餐
    if (onlyEnabled && projects.length < 2) continue;

    const sumPrice = projects.reduce(
      (acc, p) => acc + parsePriceNumber(p.price),
      0
    );
    const manualOriginal = r.original_price?.trim() || null;
    const computedOriginalPrice =
      manualOriginal || (sumPrice > 0 ? `¥${Math.round(sumPrice * 100) / 100}` : null);
    const originalNum = parsePriceNumber(computedOriginalPrice);
    const bundleNum = parsePriceNumber(r.price);
    const savingsAmount =
      originalNum > bundleNum && bundleNum > 0
        ? Math.round((originalNum - bundleNum) * 100) / 100
        : 0;

    out.push({
      id: r.id,
      title: r.title,
      subtitle: r.subtitle,
      badge: r.badge,
      projectIds: ids,
      projects,
      price: r.price,
      originalPrice: manualOriginal,
      computedOriginalPrice,
      savingsAmount,
      purchaseUrl: r.purchase_url,
      sortOrder: r.sort_order,
      enabled: r.enabled === 1,
      codeStock: stockByKey.get(canonicalKey(ids)) ?? 0,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }

  return out;
}

export type BundleInput = {
  title?: unknown;
  subtitle?: unknown;
  badge?: unknown;
  projectIds?: unknown;
  price?: unknown;
  originalPrice?: unknown;
  purchaseUrl?: unknown;
  sortOrder?: unknown;
  enabled?: unknown;
};

function validateBundleInput(input: BundleInput):
  | {
      ok: true;
      data: {
        title: string;
        subtitle: string | null;
        badge: string | null;
        projectIds: string[];
        price: string;
        originalPrice: string | null;
        purchaseUrl: string | null;
        sortOrder: number;
        enabled: number;
      };
    }
  | { ok: false; error: string } {
  const title = String(input.title ?? "").trim().slice(0, 80);
  if (!title) return { ok: false, error: "套餐名称不能为空" };

  const price = String(input.price ?? "").trim().slice(0, 32);
  if (!price) return { ok: false, error: "请填写套餐价格（例如 ¥299）" };

  const rawIds = Array.isArray(input.projectIds)
    ? Array.from(
        new Set(
          input.projectIds.map((x) => String(x ?? "").trim()).filter(Boolean)
        )
      )
    : [];
  if (rawIds.length < 2) {
    return { ok: false, error: "套餐合集至少需要包含 2 个项目" };
  }
  if (rawIds.length > 20) {
    return { ok: false, error: "单个套餐最多包含 20 个项目" };
  }

  const db = getDb();
  const placeholders = rawIds.map(() => "?").join(",");
  const found = db
    .prepare(
      `SELECT id FROM projects WHERE id IN (${placeholders}) AND deleted_at IS NULL`
    )
    .all(...rawIds) as Array<{ id: string }>;
  if (found.length !== rawIds.length) {
    return { ok: false, error: "包含不存在或已删除的项目" };
  }

  const subtitle = String(input.subtitle ?? "").trim().slice(0, 200) || null;
  const badge = String(input.badge ?? "").trim().slice(0, 24) || null;
  const originalPrice = String(input.originalPrice ?? "").trim().slice(0, 32) || null;
  const rawUrl = String(input.purchaseUrl ?? "").trim();
  const purchaseUrl = normalizeUrl(rawUrl);
  if (rawUrl && !purchaseUrl) {
    return { ok: false, error: "发卡/购买链接必须以 http:// 或 https:// 开头" };
  }

  const rawSort = Number(input.sortOrder ?? 0);
  const sortOrder = Number.isFinite(rawSort)
    ? Math.max(-9999, Math.min(9999, Math.floor(rawSort)))
    : 0;
  const enabled = input.enabled === false || input.enabled === 0 ? 0 : 1;

  return {
    ok: true,
    data: {
      title,
      subtitle,
      badge,
      projectIds: rawIds,
      price,
      originalPrice,
      purchaseUrl,
      sortOrder,
      enabled,
    },
  };
}

export function createBundle(
  input: BundleInput
): { ok: true; id: number } | { ok: false; error: string } {
  const checked = validateBundleInput(input);
  if (!checked.ok) return checked;
  const d = checked.data;
  const info = getDb()
    .prepare(
      `INSERT INTO project_bundles
         (title, subtitle, badge, project_ids, price, original_price, purchase_url, sort_order, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      d.title,
      d.subtitle,
      d.badge,
      JSON.stringify(d.projectIds),
      d.price,
      d.originalPrice,
      d.purchaseUrl,
      d.sortOrder,
      d.enabled
    );
  return { ok: true, id: Number(info.lastInsertRowid) };
}

export function updateBundle(
  id: number,
  input: BundleInput
): { ok: true } | { ok: false; error: string } {
  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM project_bundles WHERE id = ?")
    .get(id);
  if (!existing) return { ok: false, error: "套餐不存在" };

  const checked = validateBundleInput(input);
  if (!checked.ok) return checked;
  const d = checked.data;
  db.prepare(
    `UPDATE project_bundles
        SET title = ?, subtitle = ?, badge = ?, project_ids = ?,
            price = ?, original_price = ?, purchase_url = ?,
            sort_order = ?, enabled = ?,
            updated_at = datetime('now','localtime')
      WHERE id = ?`
  ).run(
    d.title,
    d.subtitle,
    d.badge,
    JSON.stringify(d.projectIds),
    d.price,
    d.originalPrice,
    d.purchaseUrl,
    d.sortOrder,
    d.enabled,
    id
  );
  return { ok: true };
}

export function deleteBundle(
  id: number
): { ok: true; title: string } | { ok: false; error: string } {
  const db = getDb();
  const existing = db
    .prepare("SELECT title FROM project_bundles WHERE id = ?")
    .get(id) as { title: string } | undefined;
  if (!existing) return { ok: false, error: "套餐不存在" };
  db.prepare("DELETE FROM project_bundles WHERE id = ?").run(id);
  return { ok: true, title: existing.title };
}
