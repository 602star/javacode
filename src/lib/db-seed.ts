import type Database from "better-sqlite3";
import { hashPassword } from "./crypto";
import { TECH_TAGS } from "./constants";
import { SETTING_DEFAULTS } from "./site-defaults";
import { DEMO_CONTENT } from "./demo-content";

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

export function seed(db: Database.Database) {
  // 默认管理员：优先读环境变量 ADMIN_INITIAL_USERNAME / ADMIN_INITIAL_PASSWORD，
  // 未设置时默认创建 admin / admin（首次登录后请尽快修改密码）。
  const adminCount = (
    db.prepare("SELECT COUNT(*) AS c FROM admins").get() as { c: number }
  ).c;
  if (adminCount === 0) {
    const envUser = (process.env.ADMIN_INITIAL_USERNAME || "").trim() || "admin";
    const envPwd = (process.env.ADMIN_INITIAL_PASSWORD || "").trim();
    const password = envPwd || "admin";
    db.prepare(
      "INSERT INTO admins (username, password_hash, role) VALUES (?, ?, 'super')"
    ).run(envUser, hashPassword(password));

    if (envPwd) {
      console.warn(
        `[security] 已用 ADMIN_INITIAL_PASSWORD 创建初始超管「${envUser}」，请尽快在后台修改密码。`
      );
    } else {
      console.warn(
        `[security] 已创建默认超管账号：${envUser} / admin，首次登录后请立即修改密码！`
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
