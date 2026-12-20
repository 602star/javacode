import type Database from "better-sqlite3";
import { ensureBuiltinTemplates } from "./email-templates";

export function migrate(db: Database.Database) {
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
  ensureColumn(db, "projects", "delivery_files", "delivery_files TEXT");
  ensureColumn(db, "projects", "delivery_links", "delivery_links TEXT");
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
  ensureColumn(db, "projects", "source_name", "source_name TEXT");
  ensureColumn(db, "projects", "source_dir", "source_dir TEXT");
  ensureColumn(db, "projects", "repo_url", "repo_url TEXT");
  ensureColumn(db, "projects", "cost_cents", "cost_cents INTEGER");
  ensureColumn(db, "projects", "internal_code", "internal_code TEXT");
  ensureColumn(db, "projects", "admin_note", "admin_note TEXT");
  ensureColumn(db, "projects", "purchase_url", "purchase_url TEXT");
  ensureColumn(db, "projects", "gallery", "gallery TEXT");
  ensureColumn(
    db,
    "projects",
    "sort_order",
    "sort_order INTEGER NOT NULL DEFAULT 0"
  );
  ensureColumn(
    db,
    "users",
    "token_version",
    "token_version INTEGER NOT NULL DEFAULT 0"
  );
  ensureColumn(db, "redeem_codes", "note", "note TEXT");
  ensureColumn(db, "redeem_codes", "expires_at", "expires_at TEXT");
  ensureColumn(
    db,
    "redeem_codes",
    "code_type",
    "code_type TEXT NOT NULL DEFAULT 'single'"
  );
  ensureColumn(db, "redeem_codes", "bundle_project_ids", "bundle_project_ids TEXT");
  ensureColumn(db, "redeem_codes", "issued_order_no", "issued_order_no TEXT");
  ensureColumn(db, "download_logs", "channel", "channel TEXT");
  ensureColumn(db, "download_logs", "item_label", "item_label TEXT");
  ensureColumn(db, "access_grants", "email", "email TEXT");
  ensureColumn(db, "access_grants", "price_snapshot", "price_snapshot REAL");

  // —— 密码重置令牌表（前台用户找回密码）、用户收藏表、多文件独立下载计次表 ——
  db.exec(`
    CREATE TABLE IF NOT EXISTS grant_item_downloads (
      grant_id INTEGER NOT NULL,
      item_key TEXT NOT NULL,
      download_count INTEGER NOT NULL DEFAULT 0,
      last_download_at TEXT,
      PRIMARY KEY (grant_id, item_key)
    );
    CREATE INDEX IF NOT EXISTS idx_grant_item_downloads_grant ON grant_item_downloads(grant_id);

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_pwd_reset_user ON password_reset_tokens(user_id);

    CREATE TABLE IF NOT EXISTS user_favorites (
      user_id INTEGER NOT NULL,
      project_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      PRIMARY KEY (user_id, project_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_favorites_user ON user_favorites(user_id, created_at DESC);

    -- —— 项目更新日志（Changelog）——
    CREATE TABLE IF NOT EXISTS project_changelogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      version TEXT NOT NULL,
      content TEXT NOT NULL,
      notified_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_project_changelogs_proj ON project_changelogs(project_id, id DESC);

    -- —— 失效凭证自助续期申请 ——
    CREATE TABLE IF NOT EXISTS grant_renewal_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grant_id INTEGER NOT NULL,
      project_id TEXT NOT NULL,
      user_id INTEGER,
      contact TEXT,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT,
      handled_by TEXT,
      handled_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_renewal_status ON grant_renewal_requests(status, id DESC);

    -- —— 可后台维护的常见问题（FAQ）——
    CREATE TABLE IF NOT EXISTS faqs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- —— IP 黑名单（防恶意刷接口/盗链）——
    CREATE TABLE IF NOT EXISTS ip_blacklist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip TEXT NOT NULL UNIQUE,
      reason TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- —— 已购用户真实评价 ——
    CREATE TABLE IF NOT EXISTS project_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      grant_id INTEGER NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      content TEXT NOT NULL,
      author_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      UNIQUE(project_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_project_reviews_project ON project_reviews(project_id, status, id DESC);

    -- —— 已购用户反馈（失效链接/运行报错上报）——
    CREATE TABLE IF NOT EXISTS delivery_issue_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grant_id INTEGER NOT NULL,
      project_id TEXT NOT NULL,
      user_id INTEGER,
      email TEXT,
      issue_type TEXT NOT NULL DEFAULT 'broken_link',
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      admin_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      handled_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_delivery_issues_status ON delivery_issue_reports(status, id DESC);

    -- —— 邮件模板库（用于营销群发与快捷通知）——
    CREATE TABLE IF NOT EXISTS email_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- —— 项目套餐 / 合集展示（配合套餐兑换码在前台展示打包优惠）——
    CREATE TABLE IF NOT EXISTS project_bundles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT,
      badge TEXT,
      project_ids TEXT NOT NULL DEFAULT '[]',
      price TEXT NOT NULL,
      original_price TEXT,
      purchase_url TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_project_bundles_enabled_sort
      ON project_bundles(enabled, sort_order DESC, id DESC);
  `);

  // 定时上架时间（选填，到点自动对外展示）
  ensureColumn(db, "projects", "publish_at", "publish_at TEXT");
  // 项目软删除时间（进入回收站，彻底清理时才删除磁盘文件）
  ensureColumn(db, "projects", "deleted_at", "deleted_at TEXT");
  // 记录实际上下架，普通编辑不改变时间。定时上架到点后由查询读取，
  // 在计划被替换或取消前将已生效的时间存入历史。
  ensureColumn(db, "projects", "last_listed_at", "last_listed_at TEXT");
  const addedUnlisted = ensureColumn(db, "projects", "last_unlisted_at", "last_unlisted_at TEXT");
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_admin_logs_target_action ON admin_logs(target, action, id DESC);
    CREATE TABLE IF NOT EXISTS project_internal_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      username TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_project_internal_logs ON project_internal_logs(project_id, id DESC);
    CREATE TRIGGER IF NOT EXISTS project_listing_insert AFTER INSERT ON projects
    WHEN NEW.status = 'published' AND NEW.deleted_at IS NULL
      AND COALESCE(NEW.publish_at,'') <= datetime('now','localtime')
    BEGIN
      UPDATE projects SET last_listed_at = datetime('now','localtime') WHERE id = NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS project_listing_change AFTER UPDATE OF status, publish_at, deleted_at ON projects
    WHEN NEW.status IS NOT OLD.status OR NEW.publish_at IS NOT OLD.publish_at OR NEW.deleted_at IS NOT OLD.deleted_at
    BEGIN
      UPDATE projects SET
        last_listed_at = CASE
          WHEN OLD.status = 'published' AND OLD.deleted_at IS NULL
            AND COALESCE(OLD.publish_at,'') <= datetime('now','localtime')
            THEN COALESCE(NULLIF(OLD.publish_at,''), OLD.last_listed_at)
          WHEN NEW.status = 'published' AND NEW.deleted_at IS NULL
            AND COALESCE(NEW.publish_at,'') <= datetime('now','localtime')
            THEN datetime('now','localtime')
          ELSE OLD.last_listed_at END,
        last_unlisted_at = CASE
          WHEN OLD.status = 'published' AND OLD.deleted_at IS NULL
            AND COALESCE(OLD.publish_at,'') <= datetime('now','localtime')
            AND (NEW.status <> 'published' OR NEW.deleted_at IS NOT NULL OR NEW.publish_at > datetime('now','localtime'))
            THEN datetime('now','localtime')
          ELSE OLD.last_unlisted_at END
      WHERE id = NEW.id;
    END;
  `);
  // 限时特价与截止时间（选填，到点自动恢复原价）
  ensureColumn(db, "projects", "promo_price", "promo_price TEXT");
  ensureColumn(db, "projects", "promo_ends_at", "promo_ends_at TEXT");
  // 用户客服内部备注
  ensureColumn(db, "users", "admin_note", "admin_note TEXT");
  // 评价官方回复
  ensureColumn(db, "project_reviews", "admin_reply", "admin_reply TEXT");
  ensureColumn(db, "project_reviews", "admin_reply_at", "admin_reply_at TEXT");
  // 工单处理人
  ensureColumn(db, "delivery_issue_reports", "handled_by", "handled_by TEXT");
  // 发件箱自动重试计数与下次重试时间
  ensureColumn(
    db,
    "email_outbox",
    "retry_count",
    "retry_count INTEGER NOT NULL DEFAULT 0"
  );
  ensureColumn(db, "email_outbox", "next_retry_at", "next_retry_at TEXT");
  // 邮件中心增强：群发批次、类型分类、定时发送、营销退订
  ensureColumn(db, "email_outbox", "campaign_id", "campaign_id INTEGER");
  ensureColumn(db, "email_outbox", "kind", "kind TEXT NOT NULL DEFAULT 'system'");
  ensureColumn(db, "email_outbox", "scheduled_at", "scheduled_at TEXT");
  ensureColumn(
    db,
    "email_outbox",
    "include_unsubscribe",
    "include_unsubscribe INTEGER NOT NULL DEFAULT 0"
  );
  ensureColumn(db, "email_outbox", "theme", "theme TEXT NOT NULL DEFAULT 'brand'");
  ensureColumn(
    db,
    "users",
    "marketing_opt_out",
    "marketing_opt_out INTEGER NOT NULL DEFAULT 0"
  );
  // 邮件模板扩展：系统内置键、分类（system/marketing/alert）、HTML 皮肤、可用变量提示
  ensureColumn(db, "email_templates", "code", "code TEXT");
  ensureColumn(
    db,
    "email_templates",
    "category",
    "category TEXT NOT NULL DEFAULT 'marketing'"
  );
  ensureColumn(
    db,
    "email_templates",
    "theme",
    "theme TEXT NOT NULL DEFAULT 'brand'"
  );
  ensureColumn(db, "email_templates", "variables_hint", "variables_hint TEXT");
  ensureColumn(
    db,
    "email_templates",
    "is_system",
    "is_system INTEGER NOT NULL DEFAULT 0"
  );
  db.exec(`
    CREATE TABLE IF NOT EXISTS email_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      audience_type TEXT NOT NULL,
      audience_label TEXT NOT NULL,
      audience_filter_json TEXT NOT NULL DEFAULT '{}',
      total_count INTEGER NOT NULL DEFAULT 0,
      sent_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      cancelled_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      scheduled_at TEXT,
      throttle_ms INTEGER NOT NULL DEFAULT 400,
      include_unsubscribe INTEGER NOT NULL DEFAULT 1,
      theme TEXT NOT NULL DEFAULT 'brand',
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      started_at TEXT,
      completed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS email_unsubscribes (
      email TEXT PRIMARY KEY,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_email_retry ON email_outbox(status, next_retry_at);
    CREATE INDEX IF NOT EXISTS idx_email_campaign ON email_outbox(campaign_id, status);
    CREATE INDEX IF NOT EXISTS idx_email_kind ON email_outbox(kind, id DESC);
    CREATE INDEX IF NOT EXISTS idx_email_pending_sched ON email_outbox(status, scheduled_at, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_email_templates_code ON email_templates(code) WHERE code IS NOT NULL;
  `);
  ensureColumn(db, "email_campaigns", "theme", "theme TEXT NOT NULL DEFAULT 'brand'");
  ensureBuiltinTemplates(db);

  // 预置 3 个常用邮件模板（仅在空表时写入）
  const tplCount = (
    db.prepare("SELECT COUNT(*) AS c FROM email_templates").get() as { c: number }
  ).c;
  if (tplCount === 0) {
    const insTpl = db.prepare(
      "INSERT INTO email_templates (name, subject, body) VALUES (?, ?, ?)"
    );
    insTpl.run(
      "项目版本更新通知",
      "【{{siteName}}】你兑换的项目「{{projectTitle}}」已更新",
      "你好 {{nickname}}：\n\n你之前在 {{siteName}} 兑换的项目「{{projectTitle}}」已发布新版本，修复了若干问题并补充了资料。\n\n请登录「我的兑换」使用原有凭证重新下载最新版资源。\n\n如有部署或运行问题，欢迎随时在「我的兑换」中提交反馈。"
    );
    insTpl.run(
      "毕业季 / 节日限时特惠",
      "【{{siteName}}】限时特惠活动开启，精选项目直降！",
      "你好 {{nickname}}：\n\n{{siteName}} 限时特惠活动现已开启，多款热门全栈/毕设源码项目限时直降。\n\n欢迎前往站点首页查看特价项目，感谢你的长期支持！"
    );
    insTpl.run(
      "售后满意度回访",
      "【{{siteName}}】使用体验回访：{{projectTitle}}",
      "你好 {{nickname}}：\n\n感谢你兑换「{{projectTitle}}」。项目在本地部署运行还顺利吗？\n\n如果一切顺利，欢迎在项目详情页留下你的真实评价；若遇到任何链接或环境问题，可随时在「我的兑换」点击反馈，我们会尽快协助处理。"
    );
  }

  // —— 补充索引：覆盖后台列表筛选与前台列表排序，避免全表扫 ——
  // 必须放在上面的 ensureColumn 之后：这些索引依赖增量补齐的列。
  db.exec(`
    -- 前台/后台项目列表：WHERE status + ORDER BY sort_order DESC, updated_at DESC
    CREATE INDEX IF NOT EXISTS idx_projects_status_updated ON projects(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_sort_updated ON projects(status, sort_order DESC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_category ON projects(category);
    -- 收藏转化漏斗按项目统计
    CREATE INDEX IF NOT EXISTS idx_user_favorites_project ON user_favorites(project_id);
    -- 用户画像按邮箱关联兑换记录
    CREATE INDEX IF NOT EXISTS idx_redeem_logs_email ON redeem_logs(email);
    -- 后台兑换码 / 凭证列表按项目与状态筛选、发卡幂等查单
    CREATE INDEX IF NOT EXISTS idx_redeem_codes_project ON redeem_codes(project_id);
    CREATE INDEX IF NOT EXISTS idx_redeem_codes_proj_status ON redeem_codes(project_id, status);
    CREATE INDEX IF NOT EXISTS idx_redeem_codes_order_no ON redeem_codes(issued_order_no);
    -- 后台记录 / 下载列表按结果筛选与风控聚合
    CREATE INDEX IF NOT EXISTS idx_redeem_logs_result ON redeem_logs(result);
    CREATE INDEX IF NOT EXISTS idx_download_logs_result ON download_logs(result);
    CREATE INDEX IF NOT EXISTS idx_download_logs_project ON download_logs(project_id);
    CREATE INDEX IF NOT EXISTS idx_download_logs_result_time_grant ON download_logs(result, created_at, grant_id);
    -- 后台凭证列表按撤销 / 过期 / 邮箱筛选
    CREATE INDEX IF NOT EXISTS idx_grants_revoked_expires ON access_grants(revoked, expires_at);
    CREATE INDEX IF NOT EXISTS idx_access_grants_email ON access_grants(email);
    CREATE INDEX IF NOT EXISTS idx_renewal_grant ON grant_renewal_requests(grant_id, id DESC);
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

  // —— 审计日志：级别（info / warn / danger）、结果、Request ID ——
  ensureColumn(
    db,
    "admin_logs",
    "level",
    "level TEXT NOT NULL DEFAULT 'info'"
  );
  ensureColumn(
    db,
    "admin_logs",
    "result",
    "result TEXT NOT NULL DEFAULT 'success'"
  );
  ensureColumn(db, "admin_logs", "request_id", "request_id TEXT");

  // 仅从旧版明确的单项下架记录补录。新建草稿和取消定时不能推断为下架。
  if (addedUnlisted) db.exec(`
    UPDATE projects AS p SET last_unlisted_at = (
      SELECT created_at FROM admin_logs WHERE target = p.id AND action = 'project.unpublish'
      AND result = 'success' AND created_at >= p.created_at ORDER BY id DESC LIMIT 1
    ) WHERE p.status = 'draft' AND p.last_unlisted_at IS NULL AND p.publish_at IS NULL;
  `);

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
  if (cols.some((c) => c.name === column)) return false;
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!/duplicate column name/i.test(msg)) throw e;
  }
}
