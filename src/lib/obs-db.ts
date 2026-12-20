import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./storage-paths";

/**
 * 独立的可观测性与日志数据库（data/observability.db）。
 *
 * 与主业务库（data/app.db）物理隔离的好处：
 * 1. 高频监控采样、系统日志、HTTP 指标桶写入不再与业务写事务竞争同一把 SQLite 写锁；
 * 2. 主业务库在线备份极小极快，不受 30~365 天监控历史体积拖累；
 * 3. 恢复主业务库快照时，监控日志与告警证据完整保留，便于事后复盘；
 * 4. 首次升级启动时自动将旧主库中的 obs_* 历史数据平滑迁移并清理，零人工干预。
 */

const OBS_DB_PATH = path.join(DATA_DIR, "observability.db");
const LEGACY_APP_DB_PATH = path.join(DATA_DIR, "app.db");

export const OBS_TABLE_NAMES = [
  "obs_system_logs",
  "obs_login_events",
  "obs_http_metric_buckets",
  "obs_http_error_events",
  "obs_metric_samples",
  "obs_job_heartbeats",
  "obs_task_runs",
  "obs_alert_rules",
  "obs_alert_events",
  "obs_notification_deliveries",
  "obs_traffic_buckets",
  "obs_visitor_seen",
  "obs_visits",
] as const;

export function getObsDbPath(): string {
  return OBS_DB_PATH;
}

const g = globalThis as unknown as {
  __obsDb?: Database.Database | null;
};

export function resetObsDb(): void {
  if (g.__obsDb) {
    try {
      g.__obsDb.close();
    } catch {
      // ignore close errors
    }
    g.__obsDb = null;
  }
}

function migrateObsSchema(db: Database.Database): void {
  db.exec(`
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

    CREATE TABLE IF NOT EXISTS obs_visits (
      id INTEGER PRIMARY KEY,
      at TEXT NOT NULL, visitor TEXT NOT NULL, session TEXT NOT NULL,
      kind TEXT NOT NULL, path TEXT NOT NULL, project TEXT,
      region TEXT NOT NULL, source TEXT NOT NULL, device TEXT NOT NULL,
      browser TEXT NOT NULL, os TEXT NOT NULL, logged INTEGER NOT NULL,
      entry INTEGER NOT NULL, request_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_visits_conversion ON obs_visits(visitor,project,kind,id) WHERE project IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_visits_time ON obs_visits(at);
    CREATE INDEX IF NOT EXISTS idx_visits_session ON obs_visits(session, at);
    CREATE INDEX IF NOT EXISTS idx_visits_visitor ON obs_visits(visitor, at);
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
}

function seedObsAlertRules(db: Database.Database): void {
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
    for (const r of defaultRules) {
      insertRule.run({ ...r, updated_at: nowIso });
    }
  }

  // 增量补齐业务风控告警规则（INSERT OR IGNORE 不覆盖管理员自定义配置）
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

/**
 * 一次性自动迁移：若旧主库 data/app.db 中仍存在 obs_* 表，
 * 则按列交集平滑复制数据到 observability.db，并删除旧主库中的 obs_* 表以瘦身主库。
 */
function migrateLegacyObsTablesIfPresent(obsDb: Database.Database): void {
  if (!fs.existsSync(LEGACY_APP_DB_PATH)) return;

  let attached = false;
  try {
    obsDb.prepare("ATTACH DATABASE ? AS legacy_app").run(LEGACY_APP_DB_PATH);
    attached = true;

    const existingLegacyTables = (
      obsDb
        .prepare(
          `SELECT name FROM legacy_app.sqlite_master
           WHERE type = 'table' AND name LIKE 'obs_%'`
        )
        .all() as Array<{ name: string }>
    ).map((r) => r.name);

    const legacySet = new Set(existingLegacyTables);
    const toMigrate = OBS_TABLE_NAMES.filter((t) => legacySet.has(t));
    if (toMigrate.length === 0) return;

    const copyTx = obsDb.transaction(() => {
      for (const table of toMigrate) {
        const destCols = (
          obsDb.prepare(`PRAGMA main.table_info(${table})`).all() as Array<{ name: string }>
        ).map((c) => c.name);
        const srcCols = new Set(
          (
            obsDb.prepare(`PRAGMA legacy_app.table_info(${table})`).all() as Array<{ name: string }>
          ).map((c) => c.name)
        );
        const common = destCols.filter((c) => srcCols.has(c));
        if (common.length === 0) continue;
        const colList = common.map((c) => `"${c}"`).join(", ");
        obsDb.exec(
          `INSERT OR IGNORE INTO main."${table}" (${colList}) SELECT ${colList} FROM legacy_app."${table}"`
        );
      }
    });
    copyTx();

    // 数据拷贝成功后，从旧主库移除 obs_* 表（瘦身主库与未来在线备份）
    const dropTx = obsDb.transaction(() => {
      for (const table of toMigrate) {
        obsDb.exec(`DROP TABLE IF EXISTS legacy_app."${table}"`);
      }
    });
    dropTx();
  } catch (err) {
    console.error("[obs-db] 自动迁移旧 obs_* 表失败（已跳过，不影响启动）:", err);
  } finally {
    if (attached) {
      try {
        obsDb.exec("DETACH DATABASE legacy_app");
      } catch {
        // ignore detach errors
      }
    }
  }
}

export function getObsDb(): Database.Database {
  if (g.__obsDb) return g.__obsDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const db = new Database(OBS_DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  try {
    const initSchema = db.transaction(() => {
      migrateObsSchema(db);
      const columns = db.pragma("table_info(obs_http_error_events)") as {name:string}[];
      for (const name of ["region", "source", "device", "browser", "os", "bot"]) {
        if (!columns.some(c => c.name === name)) db.exec("ALTER TABLE obs_http_error_events ADD COLUMN " + name + " TEXT");
      }
    });
    initSchema();

    // 先迁移旧主库历史数据（保留管理员自定义的告警规则与历史图表），再补齐默认规则
    migrateLegacyObsTablesIfPresent(db);

    const initSeed = db.transaction(() => {
      seedObsAlertRules(db);
    });
    initSeed();
  } catch (e) {
    try {
      db.close();
    } catch {
      // ignore
    }
    throw e;
  }

  g.__obsDb = db;
  return db;
}
