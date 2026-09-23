import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { hashPassword } from "./crypto";
import { TECH_TAGS } from "./constants";
import { SETTING_DEFAULTS } from "./site-defaults";
import { DEMO_CONTENT } from "./demo-content";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "app.db");

/** 数据库文件与数据目录路径（供系统状态页统计文件体积） */
export function getDbPaths() {
  return { dataDir: DATA_DIR, dbPath: DB_PATH };
}

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (_db) return _db;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  // 写锁冲突时等待而非立即报错。
  // 默认 0 会让并发写直接抛 SQLITE_BUSY，而调用方多处 catch{} 会把它
  // 静默吞掉，表现为日志莫名丢失。5s 足够覆盖 checkpoint 等短暂争用。
  db.pragma("busy_timeout = 5000");

  // 迁移 + 种子放进同一个事务，并且**成功后才发布连接**：
  // 若中途失败（例如并发初始化撞上 ALTER TABLE），回滚并关闭连接，
  // 避免把「半迁移的数据库」缓存进 _db 导致后续请求持续出错。
  try {
    const init = db.transaction(() => {
      migrate(db);
      seed(db);
    });
    init();
  } catch (e) {
    try {
      db.close();
    } catch {
      // 关闭失败不应掩盖原始错误
    }
    throw e;
  }

  _db = db;
  return _db;
}

function migrate(db: Database.Database) {
  db.exec(`
    -- —— 后台管理员（role: super 超管 / admin 普通管理员）——
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      status TEXT NOT NULL DEFAULT 'active',
      last_login_at TEXT,
      last_login_ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      cover TEXT,
      tags TEXT NOT NULL DEFAULT '[]',
      category TEXT NOT NULL DEFAULT 'featured',
      views INTEGER NOT NULL DEFAULT 0,
      price TEXT,
      video_id TEXT,
      status TEXT NOT NULL DEFAULT 'published',
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS redeem_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unused',
      redeemed_at TEXT,
      redeemed_ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS redeem_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL,
      project_id TEXT NOT NULL,
      ip TEXT,
      result TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS page_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL,
      title TEXT,
      ip TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS email_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      sent_at TEXT
    );

    -- —— 用户账号 ——
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      nickname TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      last_login_at TEXT
    );

    -- —— 访问授权（兑换产生的交付凭证，替代纯 cookie 方案）——
    CREATE TABLE IF NOT EXISTS access_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      project_id TEXT NOT NULL,
      user_id INTEGER,
      code TEXT,
      max_downloads INTEGER NOT NULL DEFAULT 0,
      download_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      revoked INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'redeem',
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      last_download_at TEXT
    );

    -- —— 下载审计 ——
    CREATE TABLE IF NOT EXISTS download_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grant_id INTEGER,
      project_id TEXT,
      user_id INTEGER,
      ip TEXT,
      user_agent TEXT,
      result TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- —— 后台操作审计（level: info / warn / danger）——
    CREATE TABLE IF NOT EXISTS admin_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER,
      username TEXT,
      action TEXT NOT NULL,
      target TEXT,
      detail TEXT,
      ip TEXT,
      level TEXT NOT NULL DEFAULT 'info',
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- —— 站点设置（键值对）——
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );

    -- —— 技术栈标签（可后台维护）——
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      sort INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- —— 项目分类（可后台维护）——
    CREATE TABLE IF NOT EXISTS categories (
      slug TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      sort INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_codes_status ON redeem_codes(status);
    CREATE INDEX IF NOT EXISTS idx_logs_created ON redeem_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_page_views_path ON page_views(path);
    CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at);
    CREATE INDEX IF NOT EXISTS idx_email_status ON email_outbox(status);
    CREATE INDEX IF NOT EXISTS idx_grants_user ON access_grants(user_id);
    CREATE INDEX IF NOT EXISTS idx_grants_project ON access_grants(project_id);
    CREATE INDEX IF NOT EXISTS idx_grants_token ON access_grants(token);
    CREATE INDEX IF NOT EXISTS idx_download_logs_created ON download_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_admin_logs_created ON admin_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_admin_logs_action ON admin_logs(action);
    CREATE INDEX IF NOT EXISTS idx_admin_logs_username ON admin_logs(username);
    CREATE INDEX IF NOT EXISTS idx_download_logs_user ON download_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_redeem_logs_code ON redeem_logs(code);
    CREATE INDEX IF NOT EXISTS idx_grants_code ON access_grants(code);
  `);

  // —— 增量列（兼容已有数据库，无需重建）——
  // 注意：必须先补齐这些列，下面依赖它们的索引才能建立。
  ensureColumn(db, "projects", "delivery_url", "delivery_url TEXT");
  ensureColumn(db, "projects", "delivery_code", "delivery_code TEXT");
  ensureColumn(db, "projects", "delivery_note", "delivery_note TEXT");
  ensureColumn(db, "projects", "detail", "detail TEXT");
  ensureColumn(db, "redeem_logs", "email", "email TEXT");
  // 交付防护 / 运营字段
  ensureColumn(db, "projects", "delivery_file", "delivery_file TEXT");
  ensureColumn(
    db,
    "projects",
    "delivery_expire_days",
    "delivery_expire_days INTEGER NOT NULL DEFAULT 0"
  );
  ensureColumn(
    db,
    "projects",
    "delivery_max_downloads",
    "delivery_max_downloads INTEGER NOT NULL DEFAULT 0"
  );
  ensureColumn(db, "projects", "demo_url", "demo_url TEXT");
  ensureColumn(db, "projects", "gallery", "gallery TEXT");

  // —— 补充索引：覆盖后台列表筛选与前台列表排序，避免全表扫 ——
  // 必须放在上面的 ensureColumn 之后：这些索引依赖增量补齐的列。
  db.exec(`
    -- 前台/后台项目列表：WHERE status + ORDER BY updated_at DESC
    CREATE INDEX IF NOT EXISTS idx_projects_status_updated ON projects(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_category ON projects(category);
    -- 用户画像按邮箱关联兑换记录
    CREATE INDEX IF NOT EXISTS idx_redeem_logs_email ON redeem_logs(email);
    -- 后台兑换码 / 凭证列表按项目筛选
    CREATE INDEX IF NOT EXISTS idx_redeem_codes_project ON redeem_codes(project_id);
    -- 后台记录 / 下载列表按结果筛选
    CREATE INDEX IF NOT EXISTS idx_redeem_logs_result ON redeem_logs(result);
    CREATE INDEX IF NOT EXISTS idx_download_logs_result ON download_logs(result);
    CREATE INDEX IF NOT EXISTS idx_download_logs_project ON download_logs(project_id);
    -- 后台凭证列表按撤销 / 过期筛选
    CREATE INDEX IF NOT EXISTS idx_grants_revoked_expires ON access_grants(revoked, expires_at);
    -- 后台审计日志按级别筛选
    CREATE INDEX IF NOT EXISTS idx_admin_logs_level ON admin_logs(level);
  `);

  // —— 管理员：角色 / 状态 / 登录信息 ——
  ensureColumn(
    db,
    "admins",
    "role",
    "role TEXT NOT NULL DEFAULT 'admin'"
  );
  ensureColumn(
    db,
    "admins",
    "status",
    "status TEXT NOT NULL DEFAULT 'active'"
  );
  ensureColumn(db, "admins", "last_login_at", "last_login_at TEXT");
  ensureColumn(db, "admins", "last_login_ip", "last_login_ip TEXT");
  // 会话版本号：改密码 / 被重置密码时自增，令此前签发的 token 立即失效。
  // 否则管理员被盗号后改密码也踢不掉攻击者，只能等 7 天 token 过期。
  ensureColumn(
    db,
    "admins",
    "token_version",
    "token_version INTEGER NOT NULL DEFAULT 0"
  );

  // —— 审计日志：级别（info / warn / danger）——
  ensureColumn(
    db,
    "admin_logs",
    "level",
    "level TEXT NOT NULL DEFAULT 'info'"
  );

  // —— 迁移：确保至少有一个启用的超管，否则后台会把自己锁在门外 ——
  // 仅当当前没有任何超管时，把最早创建的启用账号提升为超管。
  const hasSuper = (
    db
      .prepare("SELECT COUNT(*) AS c FROM admins WHERE role = 'super'")
      .get() as { c: number }
  ).c;
  if (hasSuper === 0) {
    const first = db
      .prepare("SELECT id FROM admins ORDER BY id LIMIT 1")
      .get() as { id: number } | undefined;
    if (first) {
      db.prepare("UPDATE admins SET role = 'super' WHERE id = ?").run(first.id);
    }
  }

  // —— 历史数据清理：已下线"免费"分类，统一归入精选 ——
  db.exec(
    "UPDATE projects SET category = 'featured' WHERE category NOT IN ('featured','custom')"
  );
  db.exec("UPDATE projects SET price = NULL WHERE price = '免费'");

  // —— 访问埋点保留策略：page_views 只增不减，长期运行会成为最大表 ——
  // 仪表盘只统计 14 天，因此保留 180 天足够；每天最多清一次，避免每次启动都扫。
  try {
    const last = (
      db
        .prepare("SELECT value FROM site_settings WHERE key = 'page_views_pruned_at'")
        .get() as { value: string } | undefined
    )?.value;
    const today = new Date().toISOString().slice(0, 10);
    if (last !== today) {
      db.prepare(
        "DELETE FROM page_views WHERE created_at < datetime('now','localtime','-180 days')"
      ).run();
      db.prepare(
        `INSERT INTO site_settings (key, value) VALUES ('page_views_pruned_at', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      ).run(today);
    }
  } catch {
    // 清理失败不影响启动
  }
}

// SQLite 不支持 ADD COLUMN IF NOT EXISTS，手动检测列是否存在。
// 检测与 ALTER 之间无锁保护，并发初始化（多 chunk / PM2 重启交叠 / Docker
// 健康检查与首个请求同时到达）可能双双通过检测，后到者会抛
// "duplicate column name"。这里把该错误视为幂等成功，避免启动期崩溃。
function ensureColumn(
  db: Database.Database,
  table: string,
  column: string,
  ddl: string
) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as {
    name: string;
  }[];
  if (cols.some((c) => c.name === column)) return;
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!/duplicate column name/i.test(msg)) throw e;
  }
}

// 示例项目的"骨架"信息；演示内容（相册 / 在线演示 / 详情模块 / 交付配置）
// 统一维护在 lib/demo-content.ts，避免两处漂移。
type SeedProject = {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  category: string;
  views: number;
  price: string | null;
  updatedAt: string;
  videoId?: string;
};

const SEED_PROJECTS: SeedProject[] = [
  {
    id: "1",
    title: "青戈音乐小程序",
    summary:
      "基于微信小程序 + SpringBoot 的在线音乐点播平台，含搜索、歌单、播放器与推荐算法。",
    tags: ["小程序", "SpringBoot", "数据库"],
    category: "featured",
    views: 12500,
    price: "¥99",
    updatedAt: "2026-08-18",
    videoId: "BV1xx411c7xx",
  },
  {
    id: "2",
    title: "Vue3 后台管理系统",
    summary:
      "Vue3 + Vite + Element Plus 的中后台通用框架，含权限、菜单、多标签页与主题切换。",
    tags: ["Vue3", "前端"],
    category: "featured",
    views: 9800,
    price: "¥129",
    updatedAt: "2026-08-02",
  },
  {
    id: "3",
    title: "SpringBoot 商城系统",
    summary: "微服务架构的电商商城，涵盖商品、订单、支付、秒杀与分布式事务。",
    tags: ["SpringBoot", "微服务", "数据库"],
    category: "featured",
    views: 15200,
    price: "¥199",
    updatedAt: "2026-07-21",
  },
  {
    id: "4",
    title: "Python 爬虫实战合集",
    summary:
      "从零入门爬虫：requests、Scrapy、Playwright，附反爬绕过与数据可视化。",
    tags: ["Python", "人工智能"],
    category: "featured",
    views: 21000,
    price: "¥59",
    updatedAt: "2026-07-10",
  },
  {
    id: "5",
    title: "Go 高并发聊天室",
    summary:
      "WebSocket + Go 实现的实时聊天室，支持多房间、在线人数统计与消息持久化。",
    tags: ["Go", "微服务"],
    category: "featured",
    views: 6400,
    price: "¥89",
    updatedAt: "2026-06-28",
  },
  {
    id: "6",
    title: "AI 问答助手",
    summary: "接入大模型 API 的智能问答机器人，支持流式输出、上下文记忆与多轮对话。",
    tags: ["人工智能", "Python", "前端"],
    category: "featured",
    views: 18700,
    price: "¥159",
    updatedAt: "2026-06-15",
  },
  {
    id: "7",
    title: "个人博客 + 简历站",
    summary: "Next.js 静态博客模板，含 Markdown 写作、暗色主题与 SEO 优化。",
    tags: ["前端", "Vue3"],
    category: "featured",
    views: 5300,
    price: "¥49",
    updatedAt: "2026-05-30",
  },
  {
    id: "8",
    title: "外卖点餐系统",
    summary: "前后端分离的外卖系统，含下单、支付、骑手接单与后台管理。",
    tags: ["小程序", "SpringBoot", "数据库"],
    category: "featured",
    views: 8900,
    price: "¥179",
    updatedAt: "2026-05-12",
  },
  {
    id: "9",
    title: "Api 工具集",
    summary: "常用接口合集，开箱即用的后端小工具：短链、二维码、图床、签名校验等。",
    tags: ["SpringBoot", "前端"],
    category: "featured",
    views: 4200,
    price: "¥79",
    updatedAt: "2026-04-20",
  },
];

/**
 * 给已存在的示例项目补齐演示内容（相册 / 在线演示 / 详情模块 / 交付配置）。
 *
 * 只在字段为空时写入，绝不覆盖管理员在后台的修改；
 * 目的是让旧数据库也能直接看到新结构的完整演示效果。
 */
function backfillDemoContent(db: Database.Database) {
  const rows = db
    .prepare(
      `SELECT id, demo_url, gallery, detail, delivery_url, delivery_code, delivery_note
         FROM projects`
    )
    .all() as Array<{
    id: string;
    demo_url: string | null;
    gallery: string | null;
    detail: string | null;
    delivery_url: string | null;
    delivery_code: string | null;
    delivery_note: string | null;
  }>;

  const update = db.prepare(
    `UPDATE projects SET
       demo_url = ?, gallery = ?, detail = ?,
       delivery_url = ?, delivery_code = ?, delivery_note = ?
     WHERE id = ?`
  );

  const isEmptyJsonArray = (v: string | null) => {
    if (!v) return true;
    try {
      const parsed = JSON.parse(v);
      return !Array.isArray(parsed) || parsed.length === 0;
    } catch {
      return true;
    }
  };

  const tx = db.transaction(() => {
    for (const r of rows) {
      const demo = DEMO_CONTENT[r.id];
      if (!demo) continue;

      const nextDemoUrl = r.demo_url?.trim() || demo.demoUrl;
      const nextGallery = isEmptyJsonArray(r.gallery)
        ? JSON.stringify(demo.gallery)
        : r.gallery;
      const nextDetail = r.detail?.trim()
        ? r.detail
        : JSON.stringify(demo.detail);

      // 交付配置：三者全空才补，避免影响已上线的交付设置
      const hasDelivery = Boolean(
        r.delivery_url || r.delivery_code || r.delivery_note
      );
      const nextDeliveryUrl = hasDelivery ? r.delivery_url : demo.deliveryUrl ?? null;
      const nextDeliveryCode = hasDelivery ? r.delivery_code : demo.deliveryCode ?? null;
      const nextDeliveryNote = hasDelivery ? r.delivery_note : demo.deliveryNote ?? null;

      const changed =
        nextDemoUrl !== r.demo_url ||
        nextGallery !== r.gallery ||
        nextDetail !== r.detail ||
        nextDeliveryUrl !== r.delivery_url ||
        nextDeliveryCode !== r.delivery_code ||
        nextDeliveryNote !== r.delivery_note;
      if (!changed) continue;

      update.run(
        nextDemoUrl,
        nextGallery,
        nextDetail,
        nextDeliveryUrl,
        nextDeliveryCode,
        nextDeliveryNote,
        r.id
      );
    }
  });
  tx();
}

const SEED_CODES: Array<[string, string]> = [
  ["CN-2026-DEMO-0001", "1"],
  ["CN-2026-DEMO-0002", "2"],
  ["CN-2026-DEMO-0003", "3"],
  ["CN-2026-DEMO-0004", "4"],
  ["CN-2026-DEMO-0005", "6"],
];

// 站点设置默认值统一维护在 site-defaults.ts，避免两处不一致

function seed(db: Database.Database) {
  // 默认管理员。
  // 不再硬编码 admin/admin123：任何空库（含 Docker 从空库启动）都会得到
  // 一个弱口令超管，配合后台接口可读 SMTP 配置 / 审计日志 / 主机信息。
  // 改为优先读环境变量 ADMIN_INITIAL_PASSWORD，否则生成随机强口令并打印一次。
  const adminCount = (
    db.prepare("SELECT COUNT(*) AS c FROM admins").get() as { c: number }
  ).c;
  if (adminCount === 0) {
    const envUser = (process.env.ADMIN_INITIAL_USERNAME || "").trim() || "admin";
    const envPwd = (process.env.ADMIN_INITIAL_PASSWORD || "").trim();
    const password =
      envPwd.length >= 12 ? envPwd : randomBytes(12).toString("base64url");
    db.prepare(
      "INSERT INTO admins (username, password_hash, role) VALUES (?, ?, 'super')"
    ).run(envUser, hashPassword(password));

    if (envPwd.length >= 12) {
      console.warn(
        `[security] 已用 ADMIN_INITIAL_PASSWORD 创建初始超管「${envUser}」，请尽快在后台修改密码。`
      );
    } else {
      console.warn(
        "[security] ============================================================"
      );
      console.warn(
        `[security] 已创建初始超管账号：${envUser} / ${password}`
      );
      console.warn(
        "[security] 该口令仅显示这一次，请立即登录并修改；也可通过环境变量"
      );
      console.warn(
        "[security] ADMIN_INITIAL_PASSWORD（≥12 位）在首次启动前指定。"
      );
      console.warn(
        "[security] ============================================================"
      );
    }
  }

  // 分类
  const catCount = (
    db.prepare("SELECT COUNT(*) AS c FROM categories").get() as { c: number }
  ).c;
  if (catCount === 0) {
    const insertCat = db.prepare(
      "INSERT INTO categories (slug, label, sort) VALUES (?, ?, ?)"
    );
    insertCat.run("featured", "精选", 1);
    insertCat.run("custom", "定制", 2);
  }

  // 技术栈标签（从预置常量初始化，之后可在后台维护）
  const tagCount = (
    db.prepare("SELECT COUNT(*) AS c FROM tags").get() as { c: number }
  ).c;
  if (tagCount === 0) {
    const insertTag = db.prepare(
      "INSERT INTO tags (name, sort) VALUES (?, ?)"
    );
    let i = 0;
    for (const t of TECH_TAGS) {
      if (t === "全部") continue; // "全部" 是筛选占位，不作为真实标签入库
      insertTag.run(t, i++);
    }
  }

  // 站点设置
  const insertSetting = db.prepare(
    "INSERT OR IGNORE INTO site_settings (key, value) VALUES (?, ?)"
  );
  for (const [k, v] of Object.entries(SETTING_DEFAULTS))
    insertSetting.run(k, v);

  // 示例项目
  const projectCount = (
    db.prepare("SELECT COUNT(*) AS c FROM projects").get() as { c: number }
  ).c;
  if (projectCount === 0) {
    const insert = db.prepare(`
      INSERT INTO projects
        (id, title, summary, cover, tags, category, views, price, video_id, status, updated_at,
         delivery_url, delivery_code, delivery_note, detail, demo_url, gallery)
      VALUES
        (@id, @title, @summary, @cover, @tags, @category, @views, @price, @video_id, 'published', @updated_at,
         @delivery_url, @delivery_code, @delivery_note, @detail, @demo_url, @gallery)
    `);
    const insertAll = db.transaction((rows: SeedProject[]) => {
      for (const r of rows) {
        const demo = DEMO_CONTENT[r.id];
        insert.run({
          id: r.id,
          title: r.title,
          summary: r.summary,
          cover: null,
          tags: JSON.stringify(r.tags),
          category: r.category,
          views: r.views,
          price: r.price,
          video_id: r.videoId ?? null,
          updated_at: r.updatedAt,
          delivery_url: demo?.deliveryUrl ?? null,
          delivery_code: demo?.deliveryCode ?? null,
          delivery_note: demo?.deliveryNote ?? null,
          detail: demo ? JSON.stringify(demo.detail) : null,
          demo_url: demo?.demoUrl ?? null,
          gallery: demo ? JSON.stringify(demo.gallery) : null,
        });
      }
    });
    insertAll(SEED_PROJECTS);
  } else {
    backfillDemoContent(db);
  }

  // 演示兑换码
  const codeCount = (
    db.prepare("SELECT COUNT(*) AS c FROM redeem_codes").get() as { c: number }
  ).c;
  if (codeCount === 0) {
    const insert = db.prepare(
      "INSERT INTO redeem_codes (code, project_id) VALUES (?, ?)"
    );
    const insertAll = db.transaction(() => {
      for (const [code, pid] of SEED_CODES) insert.run(code, pid);
    });
    insertAll();
  }
}
