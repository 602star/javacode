import { randomBytes } from "node:crypto";
import { getDb } from "./db";
import { verifyGrant as verifyLegacyGrant } from "./crypto";

export type GrantRow = {
  id: number;
  token: string;
  project_id: string;
  user_id: number | null;
  email?: string | null;
  price_snapshot?: number | null;
  code: string | null;
  max_downloads: number;
  download_count: number;
  expires_at: string | null;
  revoked: number;
  source: string;
  created_at: string;
  last_download_at: string | null;
};

export type GrantWithProject = GrantRow & {
  project_title: string | null;
  project_cover: string | null;
  project_status: string | null;
  project_delivery_code: string | null;
  project_delivery_note: string | null;
  project_delivery_file: string | null;
  project_delivery_url: string | null;
  project_delivery_files: string | null;
  project_delivery_links: string | null;
};

// 不透明随机凭证，猜不到即拿不到资源
export function newGrantToken(): string {
  return randomBytes(24).toString("hex");
}

// 与 SQLite datetime('now','localtime') 保持同格式，便于字符串直接比较
function localDateTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  );
}

export function computeExpiry(days: number): string | null {
  if (!days || days <= 0) return null;
  return localDateTime(new Date(Date.now() + days * 24 * 3600 * 1000));
}

export type CreateGrantInput = {
  projectId: string;
  userId?: number | null;
  email?: string | null;
  priceSnapshot?: number | null;
  code?: string | null;
  expireDays?: number;
  maxDownloads?: number;
  source?: string;
};

export function createGrant(input: CreateGrantInput): GrantRow | null {
  const db = getDb();
  const token = newGrantToken();

  const info = db
    .prepare(
      `INSERT INTO access_grants
         (token, project_id, user_id, email, price_snapshot, code, max_downloads, expires_at, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      token,
      input.projectId,
      input.userId ?? null,
      input.email ? input.email.trim().toLowerCase() : null,
      input.priceSnapshot ?? null,
      input.code ?? null,
      Math.max(0, Number(input.maxDownloads) || 0),
      computeExpiry(Number(input.expireDays) || 0),
      input.source ?? "redeem"
    );

  return findGrantById(Number(info.lastInsertRowid)) ?? null;
}

export function findGrantById(id: number): GrantRow | undefined {
  return getDb().prepare("SELECT * FROM access_grants WHERE id = ?").get(id) as
    | GrantRow
    | undefined;
}

export function findGrantByToken(token: string): GrantRow | undefined {
  if (!token) return undefined;
  return getDb()
    .prepare("SELECT * FROM access_grants WHERE token = ?")
    .get(token) as GrantRow | undefined;
}

export type GrantState =
  | { ok: true }
  | { ok: false; reason: "revoked" | "expired" | "exceeded"; message: string };

export function checkGrantState(
  g: GrantRow,
  options?: { ignoreDownloadLimit?: boolean }
): GrantState {
  if (g.revoked) {
    return { ok: false, reason: "revoked", message: "该下载凭证已被管理员撤销" };
  }
  if (g.expires_at) {
    const now = localDateTime(new Date());
    if (g.expires_at <= now) {
      return { ok: false, reason: "expired", message: "下载链接已过期" };
    }
  }
  if (
    !options?.ignoreDownloadLimit &&
    g.max_downloads > 0 &&
    g.download_count >= g.max_downloads
  ) {
    return {
      ok: false,
      reason: "exceeded",
      message: `下载次数已达上限（${g.max_downloads} 次）`,
    };
  }
  return { ok: true };
}

/**
 * 解析某个项目当前有效（或存在但已失效）的凭证。
 * 兼容旧版签名 cookie：旧 cookie 没有数据库记录，
 * 首次使用时把它的值登记为 token，从而平滑升级到新模型。
 */
export function resolveGrant(
  projectId: string,
  cookieToken: string | undefined | null
): GrantRow | null {
  if (!cookieToken) return null;

  const existing = findGrantByToken(cookieToken);
  if (existing) return existing.project_id === projectId ? existing : null;

  // 旧版签名凭证兼容：验证通过则补登记
  if (verifyLegacyGrant(projectId, cookieToken)) {
    try {
      getDb()
        .prepare(
          `INSERT OR IGNORE INTO access_grants
             (token, project_id, user_id, max_downloads, expires_at, source)
           VALUES (?, ?, NULL, 0, NULL, 'legacy')`
        )
        .run(cookieToken, projectId);
      return findGrantByToken(cookieToken) ?? null;
    } catch {
      return null;
    }
  }

  return null;
}

// 用户已拥有的项目凭证（同一项目只保留最新一条有效记录）
export function listGrantsByUser(userId: number): GrantWithProject[] {
  return getDb()
    .prepare(
      `SELECT g.*, p.title AS project_title, p.cover AS project_cover,
              p.status AS project_status,
              p.delivery_code AS project_delivery_code,
              p.delivery_note AS project_delivery_note,
              p.delivery_file AS project_delivery_file,
              p.delivery_url AS project_delivery_url,
              p.delivery_files AS project_delivery_files,
              p.delivery_links AS project_delivery_links
         FROM access_grants g
         LEFT JOIN projects p ON p.id = g.project_id
        WHERE g.user_id = ?
        ORDER BY g.id DESC`
    )
    .all(userId) as GrantWithProject[];
}

export function findUserGrantForProject(
  userId: number,
  projectId: string
): GrantRow | undefined {
  return getDb()
    .prepare(
      `SELECT * FROM access_grants
        WHERE user_id = ? AND project_id = ? AND revoked = 0
        ORDER BY id DESC LIMIT 1`
    )
    .get(userId, projectId) as GrantRow | undefined;
}

export function revokeGrant(id: number): boolean {
  return (
    getDb()
      .prepare("UPDATE access_grants SET revoked = 1 WHERE id = ?")
      .run(id).changes > 0
  );
}

export function restoreGrant(id: number): boolean {
  const db = getDb();
  return db.transaction(() => {
    db.prepare("DELETE FROM grant_item_downloads WHERE grant_id = ?").run(id);
    return (
      db
        .prepare(
          "UPDATE access_grants SET revoked = 0, download_count = 0 WHERE id = ?"
        )
        .run(id).changes > 0
    );
  })();
}

export function resetGrantDownloadCount(id: number): boolean {
  const db = getDb();
  return db.transaction(() => {
    db.prepare("DELETE FROM grant_item_downloads WHERE grant_id = ?").run(id);
    return (
      db
        .prepare("UPDATE access_grants SET download_count = 0 WHERE id = ?")
        .run(id).changes > 0
    );
  })();
}

export function recordDownload(
  g: GrantRow,
  ip: string | null,
  userAgent: string | null,
  result: "success" | "denied" | "error",
  meta?: { channel?: string | null; itemLabel?: string | null }
): void {
  const db = getDb();
  try {
    db.prepare(
      `INSERT INTO download_logs
         (grant_id, project_id, user_id, ip, user_agent, result, channel, item_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      g.id,
      g.project_id,
      g.user_id,
      ip,
      userAgent,
      result,
      meta?.channel ?? null,
      meta?.itemLabel ? meta.itemLabel.slice(0, 120) : null
    );
  } catch {
    // 审计失败不影响下载
  }
}

/**
 * 原子占用一次「指定交付项（文件或外链）」的下载名额。
 *
 * 多文件/多渠道场景下每个交付项独立计次，避免下载 3 个文件就把 3 次限额耗尽；
 * 单文件场景下行为与原有按凭证计次完全等价。
 * 事务内先校验凭证未撤销/未过期，再原子递增 item 计数与凭证总计数。
 */
export function tryConsumeItemDownload(
  g: GrantRow,
  itemKey: string
): { ok: true } | { ok: false; reason: "revoked" | "expired" | "exceeded"; message: string } {
  const db = getDb();
  return db.transaction(() => {
    const fresh = db
      .prepare("SELECT * FROM access_grants WHERE id = ?")
      .get(g.id) as GrantRow | undefined;
    if (!fresh) {
      return { ok: false as const, reason: "revoked" as const, message: "凭证不存在" };
    }
    const baseState = checkGrantState(fresh, { ignoreDownloadLimit: true });
    if (!baseState.ok) {
      return baseState;
    }

    const row = db
      .prepare(
        "SELECT download_count FROM grant_item_downloads WHERE grant_id = ? AND item_key = ?"
      )
      .get(fresh.id, itemKey) as { download_count: number } | undefined;
    const itemCount = row?.download_count ?? 0;

    if (fresh.max_downloads > 0 && itemCount >= fresh.max_downloads) {
      return {
        ok: false as const,
        reason: "exceeded" as const,
        message: `该文件/渠道下载次数已达上限（${fresh.max_downloads} 次）`,
      };
    }

    db.prepare(
      `INSERT INTO grant_item_downloads (grant_id, item_key, download_count, last_download_at)
       VALUES (?, ?, 1, datetime('now','localtime'))
       ON CONFLICT(grant_id, item_key) DO UPDATE SET
         download_count = download_count + 1,
         last_download_at = datetime('now','localtime')`
    ).run(fresh.id, itemKey);

    db.prepare(
      `UPDATE access_grants
          SET download_count = download_count + 1,
              last_download_at = datetime('now','localtime')
        WHERE id = ?`
    ).run(fresh.id);

    return { ok: true as const };
  })();
}

/** 获取指定交付项的最近下载记录（用于判断 Range 断点续传） */
export function getItemDownloadRecord(
  grantId: number,
  itemKey: string
): { download_count: number; last_download_at: string | null } | undefined {
  return getDb()
    .prepare(
      "SELECT download_count, last_download_at FROM grant_item_downloads WHERE grant_id = ? AND item_key = ?"
    )
    .get(grantId, itemKey) as
    | { download_count: number; last_download_at: string | null }
    | undefined;
}

/** 占用失败后回滚一次计数（文件流建立失败时调用） */
export function releaseItemDownload(g: GrantRow, itemKey: string): void {
  const db = getDb();
  try {
    db.transaction(() => {
      db.prepare(
        `UPDATE grant_item_downloads
            SET download_count = CASE WHEN download_count > 0 THEN download_count - 1 ELSE 0 END
          WHERE grant_id = ? AND item_key = ?`
      ).run(g.id, itemKey);
      db.prepare(
        `UPDATE access_grants
            SET download_count = CASE WHEN download_count > 0 THEN download_count - 1 ELSE 0 END
          WHERE id = ?`
      ).run(g.id);
    })();
  } catch {
    // 回滚失败不影响主流程
  }
}

/**
 * 原子占用一次下载名额。
 *
 * checkGrantState 只读校验、recordDownload 事后自增，两者之间没有原子性：
 * 20 个并发请求都能读到 download_count=0 < max，然后各自串流完整文件，
 * 事后计数才变成 20 —— 限次形同虚设。
 *
 * 改为「先条件更新占坑，changes>0 才算拿到名额」：
 * 条件里同时兜住撤销 / 过期 / 次数上限，多进程下也只有一个请求能占成功。
 */
export function tryConsumeDownload(g: GrantRow): boolean {
  const r = getDb()
    .prepare(
      `UPDATE access_grants
          SET download_count = download_count + 1,
              last_download_at = datetime('now','localtime')
        WHERE id = ?
          AND revoked = 0
          AND (expires_at IS NULL OR expires_at > datetime('now','localtime'))
          AND (max_downloads = 0 OR download_count < max_downloads)`
    )
    .run(g.id);
  return r.changes > 0;
}

/** 占用失败后回滚一次计数（文件流建立失败时调用） */
export function releaseDownload(g: GrantRow): void {
  try {
    getDb()
      .prepare(
        `UPDATE access_grants
            SET download_count = CASE WHEN download_count > 0 THEN download_count - 1 ELSE 0 END
          WHERE id = ?`
      )
      .run(g.id);
  } catch {
    // 回滚失败不影响主流程
  }
}

/**
 * 将本机浏览器 Cookie 中的未绑定凭证归集到已登录账号名下。
 * 解决「访客先兑换 -> 后注册/登录」后「我的兑换」为空的问题。
 */
export function claimGrantsFromCookies(
  userId: number,
  cookieList: Array<{ name: string; value: string }>
): number {
  const tokens = cookieList
    .filter((c) => c.name.startsWith("grant_") && c.value)
    .map((c) => c.value);
  if (tokens.length === 0) return 0;

  const db = getDb();
  const stmt = db.prepare(
    `UPDATE access_grants
        SET user_id = ?
      WHERE token = ? AND user_id IS NULL`
  );
  let claimed = 0;
  const run = db.transaction(() => {
    for (const token of tokens) {
      const r = stmt.run(userId, token);
      claimed += r.changes;
    }
  });
  run();
  return claimed;
}

/**
 * 登录成功后，自动归集同邮箱下尚未绑定账号的历史交付凭证。
 */
export function claimGrantsByEmail(userId: number, email: string): number {
  const norm = email.trim().toLowerCase();
  if (!norm) return 0;
  try {
    const r = getDb()
      .prepare(
        `UPDATE access_grants
            SET user_id = ?
          WHERE user_id IS NULL AND LOWER(email) = ?`
      )
      .run(userId, norm);
    return r.changes;
  } catch {
    return 0;
  }
}

export type ClaimCodeResult =
  | {
      ok: true;
      alreadyOwned?: boolean;
      projectId: string;
      claimedCount?: number;
      message: string;
    }
  | { ok: false; error: string };

/**
 * 批量读取多条凭证下各文件/渠道的独立下载次数。
 * 返回 Map<grantId, Map<itemKey, downloadCount>>。
 */
export function listItemDownloadCounts(
  grantIds: number[]
): Map<number, Map<string, number>> {
  const out = new Map<number, Map<string, number>>();
  if (grantIds.length === 0) return out;
  const placeholders = grantIds.map(() => "?").join(",");
  const rows = getDb()
    .prepare(
      `SELECT grant_id, item_key, download_count
         FROM grant_item_downloads
        WHERE grant_id IN (${placeholders})`
    )
    .all(...grantIds) as Array<{
    grant_id: number;
    item_key: string;
    download_count: number;
  }>;
  for (const r of rows) {
    let m = out.get(r.grant_id);
    if (!m) {
      m = new Map<string, number>();
      out.set(r.grant_id, m);
    }
    m.set(r.item_key, r.download_count);
  }
  return out;
}

/**
 * 登录用户凭已核销的兑换码认领未绑定账号的历史凭证。
 */
export function claimGrantByCode(
  userId: number,
  rawCode: string
): ClaimCodeResult {
  const code = rawCode.trim().toUpperCase();
  if (!code) return { ok: false, error: "请输入兑换码" };

  const db = getDb();
  const grants = db
    .prepare(
      `SELECT * FROM access_grants
        WHERE code = ?
        ORDER BY id DESC`
    )
    .all(code) as GrantRow[];

  if (grants.length === 0) {
    return {
      ok: false,
      error: "未找到该兑换码对应的凭证（若尚未兑换，请前往兑换页直接兑换）",
    };
  }

  const unbound = grants.filter((g) => g.user_id === null);
  const ownedByMe = grants.filter((g) => g.user_id === userId);
  const ownedByOther = grants.filter(
    (g) => g.user_id !== null && g.user_id !== userId
  );

  if (unbound.length === 0) {
    if (ownedByMe.length > 0) {
      return {
        ok: true,
        alreadyOwned: true,
        projectId: ownedByMe[0].project_id,
        claimedCount: 0,
        message: "该兑换码的凭证已在你的账号名下",
      };
    }
    if (ownedByOther.length > 0) {
      return {
        ok: false,
        error: "该兑换码已绑定其他账号，无法重复认领",
      };
    }
  }

  const claimedCount = db.transaction(() => {
    const r = db
      .prepare(
        "UPDATE access_grants SET user_id = ? WHERE code = ? AND user_id IS NULL"
      )
      .run(userId, code);
    return r.changes;
  })();

  if (claimedCount === 0) {
    return { ok: false, error: "该凭证已被其他账号认领" };
  }
  return {
    ok: true,
    projectId: unbound[0].project_id,
    claimedCount,
    message:
      claimedCount > 1
        ? `认领成功！套餐内的 ${claimedCount} 个项目凭证已全部绑定到你的账号`
        : "认领成功，凭证已绑定到你的账号",
  };
}
