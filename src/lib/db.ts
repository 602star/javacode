import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { hashPassword } from "./crypto";
import { TECH_TAGS } from "./constants";
import { SETTING_DEFAULTS } from "./site-defaults";
import { DEMO_CONTENT } from "./demo-content";

const DATA_DIR = process.env.APP_DATA_DIR
  ? path.resolve(process.env.APP_DATA_DIR)
  : path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "app.db");

/** 数据库文件与数据目录路径（供系统状态页统计文件体积） */
export function getDbPaths() {
  return { dataDir: DATA_DIR, dbPath: DB_PATH };
}

let _db: Database.Database | null = null;

/**
 * 关闭并重置单例数据库连接（用于在线恢复旧版备份后强制重新打开并补跑增量迁移）。
 */
export function resetDb(): void {
  if (_db) {
    try {
      _db.close();
    } catch {
      // ignore close errors
    }
    _db = null;
  }
}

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

    -- =====================================================================
    -- 可观测性核心表（统一 obs_ 前缀，时间统一 UTC ISO 8601 字符串）
    -- =====================================================================

    -- 1. 系统日志索引（warn/error/fatal 与重要业务事件，经脱敏后异步批量入库）
    CREATE TABLE IF NOT EXISTS obs_system_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      service TEXT NOT NULL DEFAULT 'web',
      instance_id TEXT NOT NULL DEFAULT '',
      level TEXT NOT NULL,
      component TEXT NOT NULL,
      event_type TEXT,
      request_id TEXT,
      message TEXT NOT NULL,
      error_json TEXT,
      extra_json TEXT NOT NULL DEFAULT '{}'
    );

    -- 2. 登录安全审计（管理员 + 前台用户，可靠直写）
    CREATE TABLE IF NOT EXISTS obs_login_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      occurred_at TEXT NOT NULL,
      actor_type TEXT NOT NULL DEFAULT 'admin',
      user_id TEXT,
      identifier_hash TEXT,
      event_type TEXT NOT NULL DEFAULT 'login.attempt',
      result TEXT NOT NULL CHECK (result IN ('success', 'failure', 'blocked')),
      reason_code TEXT,
      auth_method TEXT NOT NULL DEFAULT 'password',
      ip TEXT,
      user_agent TEXT,
      request_id TEXT
    );

    -- 3. HTTP 分钟指标桶（QPS / 5xx / 延迟直方图）
    CREATE TABLE IF NOT EXISTS obs_http_metric_buckets (
      bucket_at TEXT NOT NULL,
      service TEXT NOT NULL DEFAULT 'web',
      instance_id TEXT NOT NULL DEFAULT '',
      route_template TEXT NOT NULL,
      method TEXT NOT NULL,
      status_class TEXT NOT NULL,
      request_count INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      duration_sum_ms REAL NOT NULL DEFAULT 0,
      histogram_json TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (bucket_at, service, instance_id, route_template, method, status_class)
    );

    -- 4. HTTP 访问 / 错误请求明细（4xx/5xx 或按需抽样）
    CREATE TABLE IF NOT EXISTS obs_http_error_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      occurred_at TEXT NOT NULL,
      request_id TEXT,
      method TEXT NOT NULL,
      route_template TEXT NOT NULL,
      path TEXT NOT NULL,
      status INTEGER NOT NULL,
      duration_ms REAL NOT NULL DEFAULT 0,
      ip TEXT,
      user_agent TEXT,
      error_code TEXT,
      message TEXT
    );

    -- 5. 时序指标采样（Node 运行时 / cgroup / SQLite / 采集器自监控）
    CREATE TABLE IF NOT EXISTS obs_metric_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recorded_at TEXT NOT NULL,
      service TEXT NOT NULL DEFAULT 'web',
      instance_id TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL,
      metric_key TEXT NOT NULL,
      value REAL NOT NULL,
      unit TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ok',
      tags_json TEXT NOT NULL DEFAULT '{}'
    );

    -- 6. 采集与后台任务心跳状态机
    CREATE TABLE IF NOT EXISTS obs_job_heartbeats (
      job_key TEXT NOT NULL,
      instance_id TEXT NOT NULL DEFAULT '',
      last_status TEXT NOT NULL DEFAULT 'unknown',
      last_started_at TEXT,
      last_finished_at TEXT,
      last_success_at TEXT,
      last_failure_at TEXT,
      failure_streak INTEGER NOT NULL DEFAULT 0,
      expected_interval_sec INTEGER NOT NULL DEFAULT 60,
      max_runtime_sec INTEGER NOT NULL DEFAULT 30,
      last_duration_ms INTEGER,
      last_error_code TEXT,
      last_error_message TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (job_key, instance_id)
    );

    -- 7. 任务运行日志（1Panel 风格任务日志）
    CREATE TABLE IF NOT EXISTS obs_task_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      job_key TEXT NOT NULL,
      instance_id TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      finished_at TEXT,
      attempt INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL,
      duration_ms INTEGER,
      error_code TEXT,
      detail TEXT,
      request_id TEXT
    );

    -- 8. 告警规则 / 告警事件 / 通知投递记录（三张表闭环）
    CREATE TABLE IF NOT EXISTS obs_alert_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      metric_key TEXT NOT NULL,
      operator TEXT NOT NULL DEFAULT 'gt',
      threshold REAL NOT NULL,
      recovery_threshold REAL,
      window_seconds INTEGER NOT NULL DEFAULT 300,
      min_samples INTEGER NOT NULL DEFAULT 1,
      for_seconds INTEGER NOT NULL DEFAULT 120,
      severity TEXT NOT NULL DEFAULT 'warning',
      cooldown_seconds INTEGER NOT NULL DEFAULT 1200,
      notify_channels TEXT NOT NULL DEFAULT 'bark',
      description TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS obs_alert_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id INTEGER NOT NULL,
      rule_key TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('firing', 'acknowledged', 'resolved', 'silenced')),
      severity TEXT NOT NULL DEFAULT 'warning',
      started_at TEXT NOT NULL,
      resolved_at TEXT,
      silenced_until TEXT,
      last_evaluated_at TEXT NOT NULL,
      last_value REAL,
      threshold REAL,
      summary TEXT NOT NULL,
      dimensions_json TEXT NOT NULL DEFAULT '{}',
      related_request_id TEXT,
      dedupe_count INTEGER NOT NULL DEFAULT 1,
      last_notified_at TEXT,
      acked_by TEXT,
      acked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS obs_notification_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER,
      channel TEXT NOT NULL,
      event_kind TEXT NOT NULL DEFAULT 'firing',
      attempt INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
      http_status INTEGER,
      next_retry_at TEXT,
      last_error_code TEXT,
      last_error_message TEXT,
      summary TEXT,
      created_at TEXT NOT NULL,
      sent_at TEXT
    );

    -- 9. 网站访问分析（聚合桶 + 访客去重）
    CREATE TABLE IF NOT EXISTS obs_traffic_buckets (
      bucket_at TEXT NOT NULL,
      granularity TEXT NOT NULL DEFAULT 'hour',
      path_template TEXT NOT NULL,
      country_code TEXT NOT NULL DEFAULT 'ZZ',
      pv INTEGER NOT NULL DEFAULT 0,
      session_starts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (bucket_at, granularity, path_template, country_code)
    );

    CREATE TABLE IF NOT EXISTS obs_visitor_seen (
      visitor_hash TEXT PRIMARY KEY,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      last_session_at TEXT NOT NULL,
      last_path TEXT,
      country_code TEXT NOT NULL DEFAULT 'ZZ',
      is_logged_in INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_obs_syslog_time ON obs_system_logs(created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_syslog_level ON obs_system_logs(level, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_syslog_req ON obs_system_logs(request_id);
    CREATE INDEX IF NOT EXISTS idx_obs_login_time ON obs_login_events(occurred_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_login_result ON obs_login_events(result, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_login_ip ON obs_login_events(ip, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_http_bucket_time ON obs_http_metric_buckets(bucket_at DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_http_err_time ON obs_http_error_events(occurred_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_http_err_req ON obs_http_error_events(request_id);
    CREATE INDEX IF NOT EXISTS idx_obs_metric_series ON obs_metric_samples(metric_key, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_metric_time ON obs_metric_samples(recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_task_runs_time ON obs_task_runs(started_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_alert_events_fp ON obs_alert_events(fingerprint, status);
    CREATE INDEX IF NOT EXISTS idx_obs_alert_events_time ON obs_alert_events(started_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_deliveries_time ON obs_notification_deliveries(created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_traffic_time ON obs_traffic_buckets(granularity, bucket_at DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_visitor_last ON obs_visitor_seen(last_seen_at DESC);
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
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_email_retry ON email_outbox(status, next_retry_at);"
  );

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

  // 默认告警规则（对照设计基线 8.2，仅当规则表为空时种子化）
  const ruleCount = (
    db.prepare("SELECT COUNT(*) AS c FROM obs_alert_rules").get() as { c: number }
  ).c;
  if (ruleCount === 0) {
    const nowIso = new Date().toISOString();
    const insertRule = db.prepare(`
      INSERT OR IGNORE INTO obs_alert_rules (
        rule_key, name, enabled, metric_key, operator, threshold, recovery_threshold,
        window_seconds, min_samples, for_seconds, severity, cooldown_seconds,
        notify_channels, description, updated_by, updated_at
      ) VALUES (
        @rule_key, @name, @enabled, @metric_key, @operator, @threshold, @recovery_threshold,
        @window_seconds, @min_samples, @for_seconds, @severity, @cooldown_seconds,
        @notify_channels, @description, 'system', @updated_at
      )
    `);
    const defaultRules = [
      {
        rule_key: "container_mem_high",
        name: "容器内存使用率过高",
        enabled: 1,
        metric_key: "container_memory_usage_percent",
        operator: "gt",
        threshold: 90,
        recovery_threshold: 80,
        window_seconds: 300,
        min_samples: 3,
        for_seconds: 300,
        severity: "critical",
        cooldown_seconds: 1200,
        notify_channels: "bark",
        description: "容器 cgroup 内存使用率持续 5 分钟超过 90%（低于 80% 恢复）",
      },
      {
        rule_key: "process_rss_high",
        name: "Node 进程 RSS 内存偏高",
        enabled: 1,
        metric_key: "process_rss_mb",
        operator: "gt",
        threshold: 768,
        recovery_threshold: 640,
        window_seconds: 300,
        min_samples: 3,
        for_seconds: 300,
        severity: "warning",
        cooldown_seconds: 1800,
        notify_channels: "bark",
        description: "Node.js 进程 RSS 常驻内存持续超过 768 MiB",
      },
      {
        rule_key: "event_loop_delay_high",
        name: "事件循环延迟 P95 过高",
        enabled: 1,
        metric_key: "event_loop_delay_p95_ms",
        operator: "gt",
        threshold: 200,
        recovery_threshold: 100,
        window_seconds: 300,
        min_samples: 3,
        for_seconds: 300,
        severity: "warning",
        cooldown_seconds: 1200,
        notify_channels: "bark",
        description: "Node.js Event Loop Delay P95 持续超过 200ms",
      },
      {
        rule_key: "http_5xx_rate_high",
        name: "HTTP 5xx 错误率升高",
        enabled: 1,
        metric_key: "http_5xx_rate_percent",
        operator: "gt",
        threshold: 5,
        recovery_threshold: 2,
        window_seconds: 300,
        min_samples: 20,
        for_seconds: 180,
        severity: "critical",
        cooldown_seconds: 1200,
        notify_channels: "bark",
        description: "5 分钟窗口内 HTTP 5xx 错误率超过 5%（且至少 20 个请求）",
      },
      {
        rule_key: "http_p95_latency_high",
        name: "HTTP 请求 P95 延迟过高",
        enabled: 1,
        metric_key: "http_latency_p95_ms",
        operator: "gt",
        threshold: 1000,
        recovery_threshold: 600,
        window_seconds: 300,
        min_samples: 20,
        for_seconds: 300,
        severity: "warning",
        cooldown_seconds: 1800,
        notify_channels: "bark",
        description: "5 分钟窗口内 HTTP P95 延迟超过 1000ms",
      },
      {
        rule_key: "sqlite_wal_large",
        name: "SQLite WAL 文件过大",
        enabled: 1,
        metric_key: "sqlite_wal_mb",
        operator: "gt",
        threshold: 64,
        recovery_threshold: 32,
        window_seconds: 300,
        min_samples: 2,
        for_seconds: 300,
        severity: "warning",
        cooldown_seconds: 3600,
        notify_channels: "bark",
        description: "SQLite -wal 文件持续超过 64 MiB，建议检查长事务或触发 checkpoint",
      },
      {
        rule_key: "sqlite_busy_spike",
        name: "SQLite 写锁冲突 (SQLITE_BUSY)",
        enabled: 1,
        metric_key: "sqlite_busy_delta",
        operator: "gt",
        threshold: 5,
        recovery_threshold: 0,
        window_seconds: 300,
        min_samples: 1,
        for_seconds: 60,
        severity: "warning",
        cooldown_seconds: 1200,
        notify_channels: "bark",
        description: "5 分钟内发生多次 SQLITE_BUSY / SQLITE_LOCKED 锁冲突",
      },
      {
        rule_key: "log_sink_dropped",
        name: "日志队列发生丢弃",
        enabled: 1,
        metric_key: "log_sink_dropped_delta",
        operator: "gt",
        threshold: 0,
        recovery_threshold: 0,
        window_seconds: 300,
        min_samples: 1,
        for_seconds: 60,
        severity: "warning",
        cooldown_seconds: 1800,
        notify_channels: "bark",
        description: "异步系统日志队列已满或落库失败导致日志丢弃",
      },
    ];
    const tx = db.transaction(() => {
      for (const r of defaultRules) {
        insertRule.run({ ...r, updated_at: nowIso });
      }
    });
    tx();
  }

  // 增量补齐业务风控告警规则（兼容已有库，INSERT OR IGNORE 不覆盖管理员自定义配置）
  db.prepare(`
    INSERT OR IGNORE INTO obs_alert_rules (
      rule_key, name, enabled, metric_key, operator, threshold, recovery_threshold,
      window_seconds, min_samples, for_seconds, severity, cooldown_seconds,
      notify_channels, description, updated_by, updated_at
    ) VALUES (
      'grant_multi_ip_download',
      '单凭证多 IP 异常下载（疑似转发）',
      1,
      'grant_max_distinct_ips',
      'gte',
      3,
      1,
      3600,
      3,
      0,
      'warning',
      1800,
      'bark',
      '1 小时内单个交付凭证被 3 个及以上不同 IP 成功下载，疑似下载链接被转发传播',
      'system',
      ?
    )
  `).run(new Date().toISOString());

  // 兑换码低库存业务告警规则
  db.prepare(`
    INSERT OR IGNORE INTO obs_alert_rules (
      rule_key, name, enabled, metric_key, operator, threshold, recovery_threshold,
      window_seconds, min_samples, for_seconds, severity, cooldown_seconds,
      notify_channels, description, updated_by, updated_at
    ) VALUES (
      'redeem_code_low_stock',
      '已发布项目兑换码库存不足',
      1,
      'projects_low_code_stock',
      'gte',
      1,
      0,
      300,
      1,
      0,
      'warning',
      3600,
      'bark',
      '存在已发布且有历史发码记录的项目，当前可用兑换码剩余不足 5 张，请及时补货',
      'system',
      ?
    )
  `).run(new Date().toISOString());
}
