"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import { formatBytes, formatDuration, formatNumber, usageColor } from "@/lib/format";

type SystemInfo = {
  runtime: {
    nodeVersion: string;
    platform: string;
    arch: string;
    pid: number;
    env: string;
    hostname: string;
    uptimeSec: number;
    startedAt: string;
  };
  memory: {
    process: {
      rss: number;
      heapTotal: number;
      heapUsed: number;
      external: number;
      arrayBuffers: number;
    };
    system: { total: number; free: number; used: number; usedPct: number };
  };
  cpu: {
    count: number;
    model: string;
    loadAvg: number[];
    loadAvgSupported: boolean;
  };
  database: {
    path: string;
    sizeBytes: number;
    walBytes: number;
    shmBytes: number;
    totalBytes: number;
    pageCount: number;
    pageSize: number;
    usedPages: number;
    freelistCount: number;
    freelistBytes: number;
    journalMode: string;
    tableCount: number;
    indexCount: number;
    tables: Array<{ name: string; rows: number }>;
  };
  storage: {
    dir: string;
    exists: boolean;
    sizeBytes: number;
    fileCount: number;
  };
  integrity: { ok: boolean; detail: string } | null;
};

const PLATFORM_LABEL: Record<string, string> = {
  win32: "Windows",
  linux: "Linux",
  darwin: "macOS",
};

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
      <div className="mt-4">{children}</div>
    </div>
  );
}

/** 一行「标签 : 值」 */
function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="shrink-0 text-sm text-muted">{label}</span>
      <span className="text-right text-sm text-ink">{value}</span>
    </div>
  );
}

/** 带百分比的内存条 */
function Meter({
  label,
  used,
  total,
  pct,
}: {
  label: string;
  used: number;
  total: number;
  pct: number;
}) {
  const c = usageColor(pct);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-muted">{label}</span>
        <span className="text-sm text-ink">
          {formatBytes(used)} / {formatBytes(total)}
          <span className={`ml-2 text-xs font-medium ${c.text}`}>
            {pct.toFixed(1)}% · {c.label}
          </span>
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line">
        <div
          className={`h-full rounded-full transition-all ${c.bar}`}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
    </div>
  );
}

export default function SystemStatus() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const { loading, refresh } = useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/system");
      if (!res.ok) throw new Error("加载失败");
      return await res.json();
    },
    [],
    (data: SystemInfo) => setInfo(data)
  );

  /** 完整性检查可能扫描整库，单独按需触发 */
  async function runIntegrity() {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/admin/system?integrity=1");
      const data = await res.json();
      setInfo(data);
      setMsg(data.integrity?.ok ? "完整性检查通过" : "完整性检查发现问题");
    } catch {
      setErr("检查失败");
    } finally {
      setBusy(false);
    }
  }

  async function checkpoint() {
    if (
      !confirm(
        "执行 WAL checkpoint 会把未落盘的写入合并进主库并截断 -wal 文件。\n\n期间会短暂阻塞写入，建议在低峰期操作。继续？"
      )
    )
      return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/admin/system", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setMsg(`Checkpoint 完成，回收 ${formatBytes(data.freed)}`);
        refresh();
      } else {
        setErr(data.error || "Checkpoint 失败");
      }
    } catch {
      setErr("网络错误");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !info) {
    return <p className="text-sm text-muted">加载中...</p>;
  }
  if (!info) {
    return <p className="text-sm text-red-600">加载失败，请刷新重试。</p>;
  }

  const { runtime, memory, cpu, database, storage } = info;
  const sysPct = memory.system.usedPct;
  // 堆使用率相对上限，比 RSS 更能反映 GC 压力
  const heapPct =
    memory.process.heapTotal > 0
      ? (memory.process.heapUsed / memory.process.heapTotal) * 100
      : 0;

  return (
    <div>
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            系统状态
          </h1>
          <p className="mt-1 text-sm text-muted">
            进程内存、宿主资源、数据库体积与存储占用
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={refresh}
            disabled={busy}
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
          >
            刷新
          </button>
          <button
            onClick={runIntegrity}
            disabled={busy}
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
          >
            完整性检查
          </button>
          <button
            onClick={checkpoint}
            disabled={busy}
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
          >
            整理数据库
          </button>
        </div>
      </div>

      {msg && (
        <div className="mt-4 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">
          {msg}
        </div>
      )}
      {err && (
        <div className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-600">
          {err}
        </div>
      )}
      {info.integrity && (
        <div
          className={`mt-4 rounded-xl px-4 py-3 text-sm ${
            info.integrity.ok
              ? "border border-success/30 bg-success/10 text-success"
              : "border border-red-300 bg-red-50 text-red-600"
          }`}
        >
          {info.integrity.ok ? "✓ 数据库完整性检查通过" : "✗ 数据库可能已损坏"}
          <span className="ml-2 font-mono text-xs opacity-70">
            ({info.integrity.detail})
          </span>
        </div>
      )}

      {/* —— 概览卡片 —— */}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-sm text-muted">进程内存 (RSS)</div>
          <div className="mt-2 font-display text-2xl font-semibold text-ink">
            {formatBytes(memory.process.rss)}
          </div>
          <div className="mt-1 text-xs text-muted">
            堆 {formatBytes(memory.process.heapUsed)} / {formatBytes(memory.process.heapTotal)}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-sm text-muted">系统内存占用</div>
          <div className="mt-2 font-display text-2xl font-semibold text-ink">
            {sysPct.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-muted">
            已用 {formatBytes(memory.system.used)} / {formatBytes(memory.system.total)}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-sm text-muted">数据库体积</div>
          <div className="mt-2 font-display text-2xl font-semibold text-ink">
            {formatBytes(database.totalBytes)}
          </div>
          <div className="mt-1 text-xs text-muted">
            主库 {formatBytes(database.sizeBytes)} · WAL {formatBytes(database.walBytes)}
          </div>
        </div>        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-sm text-muted">运行时长</div>
          <div className="mt-2 font-display text-2xl font-semibold text-ink">
            {formatDuration(runtime.uptimeSec)}
          </div>
          <div className="mt-1 text-xs text-muted">PID {runtime.pid}</div>
        </div>
      </div>

      {/* —— 内存详情 —— */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="🧠 内存占用">
          <div className="space-y-4">
            <Meter
              label="宿主内存"
              used={memory.system.used}
              total={memory.system.total}
              pct={sysPct}
            />
            <Meter
              label="Node 堆"
              used={memory.process.heapUsed}
              total={memory.process.heapTotal}
              pct={heapPct}
            />
          </div>
          <div className="mt-4 divide-y divide-line border-t border-line pt-2">
            <Row label="常驻内存 RSS" value={formatBytes(memory.process.rss)} />
            <Row label="堆已用 / 上限" value={`${formatBytes(memory.process.heapUsed)} / ${formatBytes(memory.process.heapTotal)}`} />
            <Row label="堆外内存 external" value={formatBytes(memory.process.external)} />
            <Row label="ArrayBuffer" value={formatBytes(memory.process.arrayBuffers)} />
            <Row label="系统空闲" value={formatBytes(memory.system.free)} />
          </div>
          <p className="mt-3 text-xs text-muted">
            RSS 是进程实际占用的物理内存，通常明显大于堆内存；
            堆外内存主要来自 better-sqlite3 等原生模块。
          </p>
        </Card>

        <Card title="⚙️ 运行时">
          <div className="divide-y divide-line">
            <Row label="Node 版本" value={runtime.nodeVersion} />
            <Row
              label="操作系统"
              value={`${PLATFORM_LABEL[runtime.platform] ?? runtime.platform} · ${runtime.arch}`}
            />
            <Row label="运行环境" value={runtime.env} />
            <Row label="主机名" value={runtime.hostname} />
            <Row label="进程 PID" value={runtime.pid} />
            <Row label="启动时间" value={new Date(runtime.startedAt).toLocaleString("zh-CN")} />
            <Row label="已运行" value={formatDuration(runtime.uptimeSec)} />
            <Row label="CPU" value={`${cpu.count} 核 · ${cpu.model}`} />
            <Row
              label="负载 (1/5/15 分)"
              value={
                cpu.loadAvgSupported
                  ? cpu.loadAvg.map((v) => v.toFixed(2)).join(" / ")
                  : "— （Windows 不支持）"
              }
            />
          </div>
        </Card>
      </div>

      {/* —— 数据库 —— */}
      <div className="mt-6">
        <Card title="🗄️ 数据库">
          <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
            <div className="divide-y divide-line">
              <Row label="引擎" value="SQLite (better-sqlite3)" />
              <Row label="日志模式" value={database.journalMode.toUpperCase()} />
              <Row label="主库文件" value={formatBytes(database.sizeBytes)} />
              <Row
                label="WAL 文件"
                value={
                  <span className={database.walBytes > 10 * 1024 * 1024 ? "text-amber-600" : ""}>
                    {formatBytes(database.walBytes)}
                  </span>
                }
              />
              <Row label="SHM 文件" value={formatBytes(database.shmBytes)} />
              <Row label="合计占用" value={formatBytes(database.totalBytes)} />
              <Row
                label="逻辑大小"
                value={`${formatBytes(database.pageCount * database.pageSize)}（${formatNumber(database.pageCount)} 页）`}
              />
            </div>
            <div className="divide-y divide-line">
              <Row label="页大小" value={`${formatNumber(database.pageSize)} B`} />
              <Row
                label="总页数"
                value={`${formatNumber(database.pageCount)}（已用 ${formatNumber(database.usedPages)}）`}
              />
              <Row
                label="空闲页"
                value={`${formatNumber(database.freelistCount)} · ${formatBytes(database.freelistBytes)}`}
              />
              <Row label="表 / 索引" value={`${database.tableCount} / ${database.indexCount}`} />
            </div>
          </div>

          <p className="mt-3 font-mono text-xs text-muted">{database.path}</p>
          <p className="mt-2 text-xs text-muted">
            「合计占用」是磁盘实际占用；WAL 模式下未 checkpoint 的写入会先在 -wal 文件里，
            此时磁盘占用可能远大于逻辑大小。两者接近说明 WAL 已落盘。
          </p>

          {database.freelistBytes > 5 * 1024 * 1024 && (
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              空闲页已占 {formatBytes(database.freelistBytes)}。删除数据不会自动缩小文件，
              如需回收磁盘可执行 <code className="font-mono">VACUUM</code>（会短暂锁库）。
            </div>
          )}
          {database.walBytes > 10 * 1024 * 1024 && (
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              WAL 文件偏大（{formatBytes(database.walBytes)}），
              可点上方「整理数据库」触发 checkpoint 回收。
            </div>
          )}

          {/* 表行数 */}
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-ink-soft hover:text-primary">
              各表行数（{database.tableCount} 张表）
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
              {database.tables.map((t) => (
                <div
                  key={t.name}
                  className="flex items-baseline justify-between gap-2 border-b border-line py-1.5 last:border-0"
                >
                  <span className="font-mono text-xs text-muted">{t.name}</span>
                  <span className="text-sm text-ink">
                    {t.rows < 0 ? "—" : formatNumber(t.rows)}
                  </span>
                </div>
              ))}
            </div>
          </details>
        </Card>
      </div>

      {/* —— 存储 —— */}
      <div className="mt-6">
        <Card title="💾 交付文件存储">
          {storage.exists ? (
            <div className="divide-y divide-line">
              <Row label="占用体积" value={formatBytes(storage.sizeBytes)} />
              <Row label="文件数" value={formatNumber(storage.fileCount)} />
            </div>
          ) : (
            <p className="text-sm text-muted">
              尚未创建。上传交付文件后会自动生成。
            </p>
          )}
          <p className="mt-3 font-mono text-xs text-muted">{storage.dir}</p>
          <p className="mt-2 text-xs text-muted">
            站内托管的交付文件（源码包等）存放在此，不在 public 下，
            必须凭下载凭证才能获取。
          </p>
        </Card>
      </div>
    </div>
  );
}