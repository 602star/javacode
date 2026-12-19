"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { formatBytes, formatDuration, formatNumber, usageColor } from "@/lib/format";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import MaintenancePanel from "@/components/admin/MaintenancePanel";

type SqliteDbStats = {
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
  database: SqliteDbStats;
  obsDatabase?: SqliteDbStats;
  storage: {
    dir: string;
    exists: boolean;
    sizeBytes: number;
    fileCount: number;
  };
  integrity: { ok: boolean; detail: string } | null;
};

type SeriesPoint = {
  t: string;
  v: number;
  max?: number;
  min?: number;
  samples?: number;
};

type OpsRuntimeData = {
  service: string;
  instanceId: string;
  environment: string;
  range: string;
  windowStart?: string;
  windowEnd?: string;
  bucketSeconds?: number;
  config?: {
    samplingIntervalSec: number;
    metricsRetentionDays: number;
    highFreqUntil?: string | null;
  };
  process: {
    rssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
    externalBytes: number;
    arrayBuffersBytes: number;
    cpuPercentOneCore: number;
    eventLoopDelayP95Ms: number;
    eventLoopDelayP99Ms: number;
    eventLoopUtilization: number;
    uptimeSeconds: number;
  };
  container: {
    source: "cgroup_v2" | "cgroup_v1" | "unavailable";
    usedBytes: number | null;
    limitBytes: number | null;
    usagePercent: number | null;
    note: string | null;
  };
  database: {
    engine: "sqlite";
    ok: boolean;
    pingMs: number;
    journalMode: string;
    busyTimeoutMs: number;
    foreignKeys: boolean;
    busyCountTotal: number;
    lastBackupAt: string | null;
    lastBackupFile: string | null;
    backupCount: number;
  };
  logSink: {
    queueDepth: number;
    queueCapacity: number;
    enqueuedTotal: number;
    writtenTotal: number;
    droppedTotal: number;
    writeFailuresTotal: number;
    lastFlushAt: string | null;
    lastError: string | null;
  };
  heartbeats: Array<{
    job_key: string;
    instance_id: string;
    displayStatus: string;
    isStale: boolean;
    staleSeconds: number | null;
    last_success_at: string | null;
    last_failure_at: string | null;
    failure_streak: number;
    last_duration_ms: number | null;
    last_error_code: string | null;
    last_error_message: string | null;
  }>;
  series: Record<string, SeriesPoint[]>;
};

type OpsRequestsData = {
  range: string;
  totalRequests: number;
  errors5xx: number;
  errors4xx: number;
  errorRate5xx: number | null;
  qpsAverage: number;
  avgMs: number | null;
  latencyMs: { p50: number | null; p95: number | null; p99: number | null };
  statusBreakdown: Record<string, number>;
  routes: Array<{
    method: string;
    route: string;
    requests: number;
    errors5xx: number;
    errors4xx: number;
    errorRate5xx: number;
    avgMs: number | null;
    p95Ms: number | null;
  }>;
};

type OpsMeta = {
  generatedAt: string;
  dataAsOf: string | null;
  source: string;
  stale: boolean;
  samplingIntervalSeconds: number;
};

type TabKey = "runtime" | "database" | "requests" | "heartbeats" | "maintenance";

const PLATFORM_LABEL: Record<string, string> = {
  win32: "Windows",
  linux: "Linux",
  darwin: "macOS",
};

const SAMPLING_OPTIONS = [
  { value: 15, label: "每 15 秒（排障用，24h后自动恢复1分钟）" },
  { value: 30, label: "每 30 秒（排障用，24h后自动恢复1分钟）" },
  { value: 60, label: "每 1 分钟（默认）" },
  { value: 300, label: "每 5 分钟（省空间，推荐长期保留）" },
  { value: 600, label: "每 10 分钟（超省空间）" },
];

const RETENTION_PRESETS = [7, 14, 30, 90, 180, 365];

function fmtTime(raw: string | null): string {
  if (!raw) return "从未";
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleString("zh-CN", { hour12: false });
}

function fmtShortTime(raw: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function fmtBucketLabel(sec?: number): string | null {
  if (!sec || sec <= 0) return null;
  if (sec < 3600) return `${Math.round(sec / 60)} 分钟均值聚合`;
  return `${Math.round(sec / 3600)} 小时均值聚合`;
}

function fmtIntervalShort(sec: number): string {
  if (sec < 60) return `${sec}秒`;
  if (sec % 60 === 0) return `${sec / 60}分钟`;
  return `${sec}秒`;
}

function toDatetimeLocalValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
        {subtitle && <span className="text-xs text-muted">{subtitle}</span>}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="shrink-0 text-sm text-muted">{label}</span>
      <span className="text-right text-sm text-ink">{value}</span>
    </div>
  );
}

function Meter({ label, used, total, pct }: { label: string; used: number; total: number; pct: number }) {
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
        <div className={`h-full rounded-full transition-all ${c.bar}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
    </div>
  );
}

/** 可交互零依赖 SVG 折线图（支持悬停十字线与精确时间/数值提示、点击放大） */
function Sparkline({
  title,
  unit,
  points,
  color = "#2563eb",
  bucketSeconds,
  expanded = false,
  onExpand,
}: {
  title: string;
  unit: string;
  points: SeriesPoint[];
  color?: string;
  bucketSeconds?: number;
  expanded?: boolean;
  onExpand?: () => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const stats = useMemo(() => {
    if (points.length === 0) {
      return { latest: null as number | null, maxVal: 1, minVal: 0, avgVal: null as number | null };
    }
    const vals = points.map((p) => p.v);
    const maxVal = Math.max(...points.map((p) => p.max ?? p.v));
    const minVal = Math.min(...points.map((p) => p.min ?? p.v));
    const avgVal = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
    return { latest: points[points.length - 1].v, maxVal, minVal, avgVal };
  }, [points]);

  const w = expanded ? 720 : 300;
  const h = expanded ? 220 : 76;
  const padY = expanded ? 16 : 6;
  const yMin = Math.min(stats.minVal, 0);
  const yMax = Math.max(stats.maxVal, yMin + 1);
  const span = Math.max(yMax - yMin, 0.01);

  const coords = useMemo(() => {
    if (points.length < 2) return [];
    return points.map((p, idx) => {
      const x = (idx / (points.length - 1)) * w;
      const y = h - ((p.v - yMin) / span) * (h - padY * 2) - padY;
      return { x, y, point: p };
    });
  }, [points, w, h, padY, yMin, span]);

  const poly = useMemo(
    () => coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" "),
    [coords]
  );

  const active = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const bucketLabel = fmtBucketLabel(bucketSeconds);

  function handleMouseMove(e: React.MouseEvent<SVGSVGElement>) {
    if (coords.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(rect.width, 1)));
    const idx = Math.round(relX * (coords.length - 1));
    setHoverIdx(idx);
  }

  return (
    <div className="rounded-xl border border-line bg-bg p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="truncate text-xs font-medium text-ink-soft">{title}</span>
          {bucketLabel && expanded && (
            <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-muted border border-line">
              {bucketLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-xs text-ink">
            {active
              ? `${active.point.v} ${unit}`
              : stats.latest === null
                ? "未采集"
                : `${stats.latest} ${unit}`}
          </span>
          {!expanded && onExpand && points.length >= 2 && (
            <button
              type="button"
              onClick={onExpand}
              title="放大查看详情"
              className="rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] text-muted hover:border-primary hover:text-primary"
            >
              放大
            </button>
          )}
        </div>
      </div>

      {/* 悬停时间提示栏 */}
      <div className="mt-1 h-4 text-[10px] text-muted">
        {active ? (
          <span className="font-mono text-ink-soft">
            {fmtTime(active.point.t)}
            {active.point.max !== undefined && active.point.min !== undefined
              ? ` · 区间 ${active.point.min}~${active.point.max} ${unit} (${active.point.samples ?? 1}点)`
              : ""}
          </span>
        ) : points.length >= 2 ? (
          <span>
            {fmtShortTime(points[0].t)} → {fmtShortTime(points[points.length - 1].t)}
          </span>
        ) : (
          <span>悬停曲线可查看精确时间点</span>
        )}
      </div>

      {points.length < 2 ? (
        <div
          className={`mt-1 flex items-center justify-center text-xs text-muted ${
            expanded ? "h-[220px]" : "h-[76px]"
          }`}
        >
          {points.length === 0 ? "当前时间区间暂无采样点" : "已采 1 个点，需 ≥2 个点绘制曲线"}
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className={`mt-1 w-full cursor-crosshair overflow-visible ${expanded ? "h-[220px]" : "h-[76px]"}`}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* 水平参考线 */}
          <line x1="0" y1={padY} x2={w} y2={padY} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="3 3" />
          <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="3 3" />
          <line x1="0" y1={h - padY} x2={w} y2={h - padY} stroke="currentColor" strokeOpacity="0.08" />

          <polyline fill="none" stroke={color} strokeWidth={expanded ? "2.2" : "2"} points={poly} />

          {active && (
            <>
              <line
                x1={active.x}
                y1={0}
                x2={active.x}
                y2={h}
                stroke={color}
                strokeOpacity="0.35"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle cx={active.x} cy={active.y} r={expanded ? 4.5 : 3.5} fill={color} stroke="#fff" strokeWidth="1.5" />
            </>
          )}
        </svg>
      )}

      <div className="mt-1 flex flex-wrap justify-between gap-2 text-[10px] text-muted">
        <span>
          样本 {points.length} {bucketLabel ? "桶" : "个"}
          {stats.avgVal !== null ? ` · 均值 ${stats.avgVal} ${unit}` : ""}
        </span>
        <span>
          峰值 {points.length > 0 ? `${stats.maxVal} ${unit}` : "-"}
          {expanded && points.length > 0 ? ` · 谷值 ${stats.minVal} ${unit}` : ""}
        </span>
      </div>
    </div>
  );
}

export default function SystemStatus() {
  const { toast, confirmDialog } = useAdminFeedback();
  const [tab, setTab] = useState<TabKey>("runtime");
  const [range, setRange] = useState("1h");
  const [customFrom, setCustomFrom] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() - 24 * 3600 * 1000))
  );
  const [customTo, setCustomTo] = useState(() => toDatetimeLocalValue(new Date()));

  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [ops, setOps] = useState<OpsRuntimeData | null>(null);
  const [opsMeta, setOpsMeta] = useState<OpsMeta | null>(null);
  const [reqData, setReqData] = useState<OpsRequestsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // 采集策略在线配置面板
  const [showPolicy, setShowPolicy] = useState(false);
  const [draftInterval, setDraftInterval] = useState(60);
  const [draftRetention, setDraftRetention] = useState(30);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // 放大图表弹窗
  const [expandedChart, setExpandedChart] = useState<{
    key: string;
    title: string;
    unit: string;
    color: string;
  } | null>(null);

  const buildRangeQuery = useCallback(
    (r: string, fromStr: string, toStr: string) => {
      if (r === "custom" && fromStr) {
        const fromIso = new Date(fromStr).toISOString();
        const toIso = toStr ? new Date(toStr).toISOString() : new Date().toISOString();
        return `range=custom&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`;
      }
      return `range=${encodeURIComponent(r)}`;
    },
    []
  );

  const loadAll = useCallback(
    async (r: string, fromStr = customFrom, toStr = customTo) => {
      setLoading(true);
      setErr("");
      const q = buildRangeQuery(r, fromStr, toStr);
      try {
        const [sysRes, opsRes, reqRes] = await Promise.all([
          fetch("/api/admin/system"),
          fetch(`/api/admin/ops/runtime?${q}`),
          fetch(`/api/admin/ops/requests?${q}`),
        ]);
        if (sysRes.ok) {
          setInfo(await sysRes.json());
        } else {
          const j = await sysRes.json().catch(() => ({}));
          setErr(j.error || "加载系统状态失败");
        }
        if (opsRes.ok) {
          const j = await opsRes.json();
          const data: OpsRuntimeData | null = j.data ?? null;
          setOps(data);
          setOpsMeta(j.meta ?? null);
          if (data?.config) {
            setDraftInterval(data.config.samplingIntervalSec);
            setDraftRetention(data.config.metricsRetentionDays);
          }
        } else {
          setOps(null);
        }
        if (reqRes.ok) {
          const j = await reqRes.json();
          setReqData(j.data ?? null);
        } else {
          setReqData(null);
        }
      } catch {
        setErr("网络错误，无法加载运行监控数据");
      } finally {
        setLoading(false);
      }
    },
    [buildRangeQuery, customFrom, customTo]
  );

  useEffect(() => {
    if (range === "custom") return; // 自定义区间由用户点“应用区间”触发
    let active = true;
    const q = `range=${encodeURIComponent(range)}`;
    (async () => {
      try {
        const [sysRes, opsRes, reqRes] = await Promise.all([
          fetch("/api/admin/system"),
          fetch(`/api/admin/ops/runtime?${q}`),
          fetch(`/api/admin/ops/requests?${q}`),
        ]);
        if (!active) return;
        if (sysRes.ok) {
          setInfo(await sysRes.json());
        } else {
          const j = await sysRes.json().catch(() => ({}));
          setErr(j.error || "加载系统状态失败");
        }
        if (opsRes.ok) {
          const j = await opsRes.json();
          const data: OpsRuntimeData | null = j.data ?? null;
          setOps(data);
          setOpsMeta(j.meta ?? null);
          if (data?.config) {
            setDraftInterval(data.config.samplingIntervalSec);
            setDraftRetention(data.config.metricsRetentionDays);
          }
        } else {
          setOps(null);
        }
        if (reqRes.ok) {
          const j = await reqRes.json();
          setReqData(j.data ?? null);
        } else {
          setReqData(null);
        }
      } catch {
        if (active) setErr("网络错误，无法加载运行监控数据");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [range]);

  async function sampleNow() {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/ops/runtime", { method: "POST" });
      if (res.ok) {
        setMsg("已完成一次实时指标采样与告警评估");
        await loadAll(range);
      } else {
        const j = await res.json().catch(() => ({}));
        const errMsg = j.error || "采样失败";
        setErr(errMsg);
        toast(errMsg, "error");
      }
    } catch {
      setErr("网络错误，采样请求失败");
      toast("网络错误，采样请求失败", "error");
    } finally {
      setBusy(false);
    }
  }

  async function savePolicy() {
    setSavingPolicy(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/admin/ops/runtime", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          samplingIntervalSec: draftInterval,
          metricsRetentionDays: draftRetention,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        const okMsg = `已生效：每 ${fmtIntervalShort(draftInterval)} 采集一次，图表数据保留 ${draftRetention} 天`;
        setMsg(okMsg);
        toast(okMsg);
        setShowPolicy(false);
        await loadAll(range);
      } else {
        const errMsg = j.error || "保存采集策略失败";
        setErr(errMsg);
        toast(errMsg, "error");
      }
    } catch {
      toast("网络错误，保存失败", "error");
    } finally {
      setSavingPolicy(false);
    }
  }

  function exportData(format: "csv" | "json") {
    const q = buildRangeQuery(range, customFrom, customTo);
    const endpoint =
      tab === "requests" ? "/api/admin/ops/requests" : "/api/admin/ops/runtime";
    const a = document.createElement("a");
    a.href = `${endpoint}?${q}&export=${format}`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function runIntegrity() {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/admin/system?integrity=1");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = data.error || "完整性检查失败";
        setErr(errMsg);
        toast(errMsg, "error");
        return;
      }
      setInfo(data);
      setMsg(data.integrity?.ok ? "完整性检查通过" : "完整性检查发现问题");
    } catch {
      setErr("检查失败");
      toast("完整性检查失败", "error");
    } finally {
      setBusy(false);
    }
  }

  async function checkpoint() {
    const ok = await confirmDialog({
      title: "触发 WAL Checkpoint",
      message:
        "执行 WAL checkpoint 会把未落盘的写入合并进主库并截断 -wal 文件。继续？",
      confirmText: "继续执行",
    });
    if (!ok) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/admin/system", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg(`Checkpoint 完成，回收 ${formatBytes(data.freed)}`);
        await loadAll(range);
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

  const { runtime, memory, cpu, database, obsDatabase, storage } = info;
  const sysPct = memory.system.usedPct;
  const heapPct =
    memory.process.heapTotal > 0
      ? (memory.process.heapUsed / memory.process.heapTotal) * 100
      : 0;

  const curIntervalSec = ops?.config?.samplingIntervalSec ?? opsMeta?.samplingIntervalSeconds ?? 60;
  const curRetentionDays = ops?.config?.metricsRetentionDays ?? 30;
  const highFreqUntil = ops?.config?.highFreqUntil ?? null;
  const bucketNote = fmtBucketLabel(ops?.bucketSeconds);

  return (
    <div>
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold text-ink">运行监控</h1>
            {opsMeta && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  opsMeta.stale ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"
                }`}
              >
                {opsMeta.stale ? "数据过期 / 待采样" : "采集正常"}
              </span>
            )}
            {highFreqUntil && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                高频排障中 · {fmtShortTime(highFreqUntil)} 自动恢复 1 分钟
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted">
            实例 <span className="font-mono">{ops?.instanceId ?? "-"}</span> · 采集间隔{" "}
            <span className="font-mono">{fmtIntervalShort(curIntervalSec)}</span> · 指标保留{" "}
            <span className="font-mono">{curRetentionDays} 天</span> · 最近采样：
            {opsMeta?.dataAsOf ? fmtTime(opsMeta.dataAsOf) : "未采集"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab !== "maintenance" && (
            <>
              <select
                value={range}
                onChange={(e) => setRange(e.target.value)}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-soft"
              >
                <option value="15m">近 15 分钟</option>
                <option value="1h">近 1 小时</option>
                <option value="6h">近 6 小时</option>
                <option value="24h">近 24 小时</option>
                <option value="7d">近 7 天</option>
                <option value="30d">近 30 天</option>
                <option value="90d">近 90 天</option>
                <option value="180d">近 180 天</option>
                <option value="365d">近 1 年</option>
                <option value="custom">自定义区间...</option>
              </select>
              <button
                type="button"
                onClick={() => setShowPolicy((v) => !v)}
                className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
                  showPolicy
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
                }`}
              >
                采集策略
              </button>
              <button
                type="button"
                onClick={() => exportData("csv")}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary"
                title={tab === "requests" ? "导出当前区间 API 路由统计 CSV" : "导出当前区间监控指标 CSV（Excel 可直接打开）"}
              >
                导出 CSV
              </button>
              <button
                type="button"
                onClick={() => exportData("json")}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary"
                title={tab === "requests" ? "导出当前区间 API 路由统计 JSON" : "导出当前区间监控指标 JSON"}
              >
                JSON
              </button>
            </>
          )}
          <button
            onClick={sampleNow}
            disabled={busy}
            className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
          >
            立即采样
          </button>
          <button
            onClick={() => void loadAll(range)}
            disabled={busy}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            刷新
          </button>
        </div>
      </div>

      {/* 自定义时间区间选择栏 */}
      {range === "custom" && tab !== "maintenance" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          <span className="text-xs font-medium text-muted">自定义时间区间：</span>
          <input
            type="datetime-local"
            value={customFrom}
            onChange={(e) => setCustomFrom(e.target.value)}
            className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
          />
          <span className="text-xs text-muted">至</span>
          <input
            type="datetime-local"
            value={customTo}
            onChange={(e) => setCustomTo(e.target.value)}
            className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
          />
          <button
            type="button"
            onClick={() => void loadAll("custom", customFrom, customTo)}
            disabled={loading}
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-50"
          >
            应用查询
          </button>
        </div>
      )}

      {/* 采集间隔与保留周期在线配置面板 */}
      {showPolicy && (
        <div className="mt-3 rounded-xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-xs font-medium text-muted">后台采集频率（热生效，无需重启）</label>
              <select
                value={draftInterval}
                onChange={(e) => setDraftInterval(Number(e.target.value))}
                className="mt-1.5 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-ink"
              >
                {SAMPLING_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted">监控指标保留天数（3～365 天）</label>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  min={3}
                  max={365}
                  value={draftRetention}
                  onChange={(e) => setDraftRetention(Number(e.target.value))}
                  className="w-20 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm text-ink"
                />
                {RETENTION_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDraftRetention(d)}
                    className={`rounded-md border px-2 py-1 text-xs ${
                      draftRetention === d
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-line bg-bg text-muted hover:text-ink"
                    }`}
                  >
                    {d}天
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={savePolicy}
                disabled={savingPolicy}
                className="rounded-lg bg-primary px-4 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
              >
                {savingPolicy ? "保存中..." : "保存生效"}
              </button>
              <button
                type="button"
                onClick={() => setShowPolicy(false)}
                className="rounded-lg border border-line px-3 py-1.5 text-sm text-muted hover:text-ink"
              >
                收起
              </button>
            </div>
          </div>
          <p className="mt-2.5 text-xs text-muted">
            提示：监控指标与系统日志已独立存储于 <span className="font-mono">observability.db</span>，与主业务库完全隔离写锁与备份体积。选择 15 秒 / 30 秒高频排障模式会在 24 小时后自动回退为 1 分钟默认频率；长期保留 90～365 天建议设为 5 分钟或 10 分钟。
          </p>
        </div>
      )}

      {msg && (
        <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {msg}
        </div>
      )}
      {err && (
        <div className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-600">
          {err}
        </div>
      )}

      {/* 子视图标签 */}
      <div className="mt-5 flex flex-wrap gap-2 border-b border-line pb-3">
        {(
          [
            { key: "runtime", label: "应用自身 & 容器" },
            { key: "database", label: "SQLite 数据库" },
            { key: "requests", label: "请求分析 (API)" },
            { key: "heartbeats", label: "采集任务 & 队列自监控" },
            { key: "maintenance", label: "备份与维护" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium ${
              tab === t.key
                ? "bg-primary text-white"
                : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* —— Tab 1：应用自身 & 容器 —— */}
      {tab === "runtime" && (
        <>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="text-sm text-muted">进程内存 (RSS)</div>
              <div className="mt-2 font-display text-2xl font-semibold text-ink">
                {formatBytes(memory.process.rss)}
              </div>
              <div className="mt-1 text-xs text-muted">
                V8 堆 {formatBytes(memory.process.heapUsed)} / {formatBytes(memory.process.heapTotal)}
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="text-sm text-muted">容器内存 (cgroup)</div>
              <div className="mt-2 font-display text-2xl font-semibold text-ink">
                {ops?.container.usedBytes != null ? formatBytes(ops.container.usedBytes) : "未采集"}
              </div>
              <div className="mt-1 text-xs text-muted">
                {ops?.container.usagePercent != null
                  ? `限额占比 ${ops.container.usagePercent}% (${ops.container.source})`
                  : ops?.container.note || "无 cgroup 限额"}
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="text-sm text-muted">事件循环延迟 (ELD P95)</div>
              <div className="mt-2 font-display text-2xl font-semibold text-ink">
                {ops ? `${ops.process.eventLoopDelayP95Ms} ms` : "-"}
              </div>
              <div className="mt-1 text-xs text-muted">
                P99: {ops ? `${ops.process.eventLoopDelayP99Ms} ms` : "-"} · ELU:{" "}
                {ops ? `${(ops.process.eventLoopUtilization * 100).toFixed(1)}%` : "-"}
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="text-sm text-muted">进程 CPU (单核基准)</div>
              <div className="mt-2 font-display text-2xl font-semibold text-ink">
                {ops ? `${ops.process.cpuPercentOneCore}%` : "-"}
              </div>
              <div className="mt-1 text-xs text-muted">
                运行时长 {formatDuration(runtime.uptimeSec)} · PID {runtime.pid}
              </div>
            </div>
          </div>

          {/* 历史趋势曲线 */}
          {ops && (
            <div className="mt-5">
              {bucketNote && (
                <div className="mb-2 flex items-center justify-between text-xs text-muted">
                  <span>当前长跨度图表已自动采用「{bucketNote}」，悬停可看每桶极值，导出 CSV/JSON 为原始明细。</span>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Sparkline
                  title="Node RSS 趋势"
                  unit="MiB"
                  points={ops.series.process_rss_mb ?? []}
                  color="#2563eb"
                  bucketSeconds={ops.bucketSeconds}
                  onExpand={() =>
                    setExpandedChart({ key: "process_rss_mb", title: "Node RSS 趋势", unit: "MiB", color: "#2563eb" })
                  }
                />
                <Sparkline
                  title="Event Loop P95"
                  unit="ms"
                  points={ops.series.event_loop_delay_p95_ms ?? []}
                  color="#d97706"
                  bucketSeconds={ops.bucketSeconds}
                  onExpand={() =>
                    setExpandedChart({
                      key: "event_loop_delay_p95_ms",
                      title: "Event Loop P95",
                      unit: "ms",
                      color: "#d97706",
                    })
                  }
                />
                <Sparkline
                  title="进程 CPU (单核%)"
                  unit="%"
                  points={ops.series.process_cpu_percent_one_core ?? []}
                  color="#059669"
                  bucketSeconds={ops.bucketSeconds}
                  onExpand={() =>
                    setExpandedChart({
                      key: "process_cpu_percent_one_core",
                      title: "进程 CPU (单核%)",
                      unit: "%",
                      color: "#059669",
                    })
                  }
                />
                <Sparkline
                  title="SQLite WAL 体积"
                  unit="MiB"
                  points={ops.series.sqlite_wal_mb ?? []}
                  color="#7c3aed"
                  bucketSeconds={ops.bucketSeconds}
                  onExpand={() =>
                    setExpandedChart({ key: "sqlite_wal_mb", title: "SQLite WAL 体积", unit: "MiB", color: "#7c3aed" })
                  }
                />
              </div>
            </div>
          )}

          {/* 内存与运行时明细 */}
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title="🧠 内存口径区分" subtitle="进程 / 容器 / 宿主机独立展示">
              <div className="space-y-4">
                <Meter label="宿主机内存" used={memory.system.used} total={memory.system.total} pct={sysPct} />
                <Meter label="Node V8 堆" used={memory.process.heapUsed} total={memory.process.heapTotal} pct={heapPct} />
              </div>
              <div className="mt-4 divide-y divide-line border-t border-line pt-2">
                <Row label="进程常驻 RSS" value={formatBytes(memory.process.rss)} />
                <Row label="堆外 external / ArrayBuffers" value={`${formatBytes(memory.process.external)} / ${formatBytes(memory.process.arrayBuffers)}`} />
                <Row
                  label="容器 cgroup 内存"
                  value={
                    ops?.container.usedBytes != null
                      ? `${formatBytes(ops.container.usedBytes)} / ${ops.container.limitBytes != null ? formatBytes(ops.container.limitBytes) : "未设上限"}`
                      : ops?.container.note ?? "非 Linux 容器"
                  }
                />
              </div>
            </Card>

            <Card title="⚙️ 运行时与宿主信息">
              <div className="divide-y divide-line">
                <Row label="Node 版本" value={runtime.nodeVersion} />
                <Row label="操作系统" value={`${PLATFORM_LABEL[runtime.platform] ?? runtime.platform} · ${runtime.arch}`} />
                <Row label="环境 / 主机名" value={`${runtime.env} · ${runtime.hostname}`} />
                <Row label="启动时间" value={fmtTime(runtime.startedAt)} />
                <Row label="CPU" value={`${cpu.count} 核 · ${cpu.model}`} />
                <Row
                  label="宿主负载 (1/5/15m)"
                  value={cpu.loadAvgSupported ? cpu.loadAvg.map((v) => v.toFixed(2)).join(" / ") : "—"}
                />
              </div>
            </Card>
          </div>
        </>
      )}

      {/* —— Tab 2：SQLite 数据库 —— */}
      {tab === "database" && (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={runIntegrity}
              disabled={busy}
              className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
            >
              完整性检查 (PRAGMA quick_check)
            </button>
            <button
              onClick={checkpoint}
              disabled={busy}
              className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
            >
              触发 WAL Checkpoint
            </button>
            <button
              type="button"
              onClick={() => setTab("maintenance")}
              className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-primary hover:border-primary"
            >
              前往备份与维护 →
            </button>
          </div>

          {info.integrity && (
            <div
              className={`rounded-xl px-4 py-3 text-sm ${
                info.integrity.ok
                  ? "border border-emerald-300 bg-emerald-50 text-emerald-700"
                  : "border border-red-300 bg-red-50 text-red-600"
              }`}
            >
              {info.integrity.ok ? "✓ 数据库完整性检查通过" : "✗ 数据库可能已损坏"} ({info.integrity.detail})
            </div>
          )}

          <Card title="🗄️ 主业务库 (app.db)" subtitle="SQLite (better-sqlite3) · WAL 模式 · 在线备份对象">
            <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
              <div className="divide-y divide-line">
                <Row label="连通性 / Ping" value={ops?.database.ok ? `正常 (${ops.database.pingMs} ms)` : "异常"} />
                <Row label="journal_mode / busy_timeout" value={`${database.journalMode.toUpperCase()} / ${ops?.database.busyTimeoutMs ?? 5000} ms`} />
                <Row label="foreign_keys" value={ops?.database.foreignKeys ? "ON" : "OFF"} />
                <Row label="主库 / WAL / SHM" value={`${formatBytes(database.sizeBytes)} / ${formatBytes(database.walBytes)} / ${formatBytes(database.shmBytes)}`} />
                <Row label="总占用体积" value={formatBytes(database.totalBytes)} />
              </div>
              <div className="divide-y divide-line">
                <Row label="SQLITE_BUSY 累计" value={formatNumber(ops?.database.busyCountTotal ?? 0)} />
                <Row label="最近备份时间" value={ops?.database.lastBackupAt ? fmtTime(ops.database.lastBackupAt) : "未检测到备份文件"} />
                <Row label="备份份数" value={`${ops?.database.backupCount ?? 0} 份`} />
                <Row label="空闲页" value={`${formatNumber(database.freelistCount)} (${formatBytes(database.freelistBytes)})`} />
                <Row label="表 / 索引数" value={`${database.tableCount} / ${database.indexCount}`} />
              </div>
            </div>

            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium text-ink-soft hover:text-primary">
                查看主业务库各表行数（{database.tableCount} 张表）
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
                {database.tables.map((t) => (
                  <div key={t.name} className="flex justify-between border-b border-line py-1.5 text-xs">
                    <span className="font-mono text-muted">{t.name}</span>
                    <span className="text-ink">{t.rows < 0 ? "—" : formatNumber(t.rows)}</span>
                  </div>
                ))}
              </div>
            </details>
          </Card>

          {obsDatabase && (
            <Card title="📈 独立监控日志库 (observability.db)" subtitle="写锁隔离 · 不拖累主业务库备份体积 · 主库回滚不丢排障日志">
              <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
                <div className="divide-y divide-line">
                  <Row label="数据库文件" value={<span className="font-mono text-xs">{obsDatabase.path}</span>} />
                  <Row label="journal_mode" value={`${obsDatabase.journalMode.toUpperCase()} · synchronous=NORMAL`} />
                  <Row label="主文件 / WAL / SHM" value={`${formatBytes(obsDatabase.sizeBytes)} / ${formatBytes(obsDatabase.walBytes)} / ${formatBytes(obsDatabase.shmBytes)}`} />
                </div>
                <div className="divide-y divide-line">
                  <Row label="总占用体积" value={formatBytes(obsDatabase.totalBytes)} />
                  <Row label="空闲页" value={`${formatNumber(obsDatabase.freelistCount)} (${formatBytes(obsDatabase.freelistBytes)})`} />
                  <Row label="表 / 索引数" value={`${obsDatabase.tableCount} / ${obsDatabase.indexCount}`} />
                </div>
              </div>

              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-medium text-ink-soft hover:text-primary">
                  查看监控日志库各表行数（{obsDatabase.tableCount} 张表）
                </summary>
                <div className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
                  {obsDatabase.tables.map((t) => (
                    <div key={t.name} className="flex justify-between border-b border-line py-1.5 text-xs">
                      <span className="font-mono text-muted">{t.name}</span>
                      <span className="text-ink">{t.rows < 0 ? "—" : formatNumber(t.rows)}</span>
                    </div>
                  ))}
                </div>
              </details>
            </Card>
          )}

          <Card title="💾 交付文件存储">
            <Row label="目录" value={<span className="font-mono text-xs">{storage.dir}</span>} />
            <Row label="占用体积 / 文件数" value={storage.exists ? `${formatBytes(storage.sizeBytes)} / ${formatNumber(storage.fileCount)} 个` : "尚未创建"} />
          </Card>
        </div>
      )}

      {/* —— Tab 3：请求分析 (API) —— */}
      {tab === "requests" && (
        <div className="mt-5 space-y-5">
          {!reqData ? (
            <p className="text-sm text-muted">暂无 API 请求指标数据</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-line bg-surface p-5">
                  <div className="text-sm text-muted">API 总请求数 ({reqData.range})</div>
                  <div className="mt-2 font-display text-2xl font-semibold text-ink">
                    {formatNumber(reqData.totalRequests)}
                  </div>
                  <div className="mt-1 text-xs text-muted">平均 QPS：{reqData.qpsAverage}</div>
                </div>
                <div className="rounded-2xl border border-line bg-surface p-5">
                  <div className="text-sm text-muted">5xx 错误率</div>
                  <div className="mt-2 font-display text-2xl font-semibold text-ink">
                    {reqData.errorRate5xx === null ? "无样本" : `${reqData.errorRate5xx}%`}
                  </div>
                  <div className="mt-1 text-xs text-muted">
                    5xx: {reqData.errors5xx} · 4xx: {reqData.errors4xx}
                  </div>
                </div>
                <div className="rounded-2xl border border-line bg-surface p-5">
                  <div className="text-sm text-muted">延迟 P95</div>
                  <div className="mt-2 font-display text-2xl font-semibold text-ink">
                    {reqData.latencyMs.p95 === null ? "无样本" : `${reqData.latencyMs.p95} ms`}
                  </div>
                  <div className="mt-1 text-xs text-muted">
                    P50: {reqData.latencyMs.p50 ?? "-"} ms · P99: {reqData.latencyMs.p99 ?? "-"} ms
                  </div>
                </div>
                <div className="rounded-2xl border border-line bg-surface p-5">
                  <div className="text-sm text-muted">状态码分布</div>
                  <div className="mt-2 font-mono text-xs text-ink-soft">
                    2xx: {reqData.statusBreakdown["2xx"] ?? 0} · 3xx: {reqData.statusBreakdown["3xx"] ?? 0}
                    <br />
                    4xx: {reqData.statusBreakdown["4xx"] ?? 0} · 5xx: {reqData.statusBreakdown["5xx"] ?? 0}
                  </div>
                </div>
              </div>

              <Card title="热门归一化 API 路由 Top 20" subtitle="合并固定直方图计算真实 P95（导出可获全量路由）">
                {reqData.routes.length === 0 ? (
                  <p className="text-sm text-muted">当前时间窗口内尚无已采集的 API 请求记录。</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-bg text-left text-xs text-muted">
                        <tr>
                          <th className="px-3 py-2">方法</th>
                          <th className="px-3 py-2">路由模板</th>
                          <th className="px-3 py-2 text-right">请求数</th>
                          <th className="px-3 py-2 text-right">5xx / 4xx</th>
                          <th className="px-3 py-2 text-right">平均耗时</th>
                          <th className="px-3 py-2 text-right">P95</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {reqData.routes.map((r) => (
                          <tr key={`${r.method}-${r.route}`}>
                            <td className="px-3 py-2 font-mono text-xs font-semibold text-primary">{r.method}</td>
                            <td className="px-3 py-2 font-mono text-xs text-ink">{r.route}</td>
                            <td className="px-3 py-2 text-right">{formatNumber(r.requests)}</td>
                            <td className="px-3 py-2 text-right text-xs">
                              <span className={r.errors5xx > 0 ? "font-semibold text-red-600" : "text-muted"}>
                                {r.errors5xx}
                              </span>{" "}
                              / {r.errors4xx}
                            </td>
                            <td className="px-3 py-2 text-right text-xs text-muted">
                              {r.avgMs != null ? `${r.avgMs} ms` : "-"}
                            </td>
                            <td className="px-3 py-2 text-right text-xs font-medium text-ink">
                              {r.p95Ms != null ? `${r.p95Ms} ms` : "-"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* —— Tab 4：采集任务心跳 & 日志队列自监控 —— */}
      {tab === "heartbeats" && !ops && (
        <div className="mt-5 rounded-2xl border border-line bg-surface p-6 text-center text-sm text-muted">
          未能加载采集任务与日志队列自监控数据，请点击右上角「刷新」重试。
        </div>
      )}
      {tab === "heartbeats" && ops && (
        <div className="mt-5 space-y-5">
          <Card title="💓 采集与后台任务心跳状态机" subtitle="优先级：timeout > failed > stale > running > healthy">
            {ops.heartbeats.length === 0 ? (
              <p className="text-sm text-muted">尚无任务心跳记录，可点击右上角「立即采样」触发。</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-bg text-left text-xs text-muted">
                    <tr>
                      <th className="px-3 py-2">任务名</th>
                      <th className="px-3 py-2">状态</th>
                      <th className="px-3 py-2">最后成功</th>
                      <th className="px-3 py-2">最后失败</th>
                      <th className="px-3 py-2">耗时 / 连续失败</th>
                      <th className="px-3 py-2">最近错误</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {ops.heartbeats.map((hb) => (
                      <tr key={`${hb.job_key}-${hb.instance_id}`}>
                        <td className="px-3 py-2 font-mono text-xs text-ink">{hb.job_key}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                              hb.displayStatus === "healthy"
                                ? "bg-emerald-100 text-emerald-700"
                                : hb.displayStatus === "stale" || hb.displayStatus === "running"
                                  ? "bg-amber-100 text-amber-700"
                                  : "bg-red-100 text-red-600"
                            }`}
                          >
                            {hb.displayStatus}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">{fmtTime(hb.last_success_at)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">{fmtTime(hb.last_failure_at)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-soft">
                          {hb.last_duration_ms != null ? `${hb.last_duration_ms} ms` : "-"} / 失败 {hb.failure_streak} 次
                        </td>
                        <td className="max-w-xs truncate px-3 py-2 font-mono text-xs text-red-600">
                          {hb.last_error_message ?? "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="📦 有界异步日志写入器自监控 (OpsSystemLogSink)">
            <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
              <div className="divide-y divide-line">
                <Row label="当前队列深度 / 容量" value={`${ops.logSink.queueDepth} / ${ops.logSink.queueCapacity}`} />
                <Row label="累计入队 / 已落库" value={`${ops.logSink.enqueuedTotal} / ${ops.logSink.writtenTotal}`} />
              </div>
              <div className="divide-y divide-line">
                <Row
                  label="累计丢弃 (droppedTotal)"
                  value={
                    <span className={ops.logSink.droppedTotal > 0 ? "font-semibold text-red-600" : ""}>
                      {ops.logSink.droppedTotal}
                    </span>
                  }
                />
                <Row
                  label="写入失败次数"
                  value={
                    <span className={ops.logSink.writeFailuresTotal > 0 ? "font-semibold text-red-600" : ""}>
                      {ops.logSink.writeFailuresTotal}
                    </span>
                  }
                />
              </div>
            </div>
            {ops.logSink.lastError && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 font-mono text-xs text-red-600">
                最近写入错误：{ops.logSink.lastError}
              </p>
            )}
          </Card>
        </div>
      )}

      {/* —— Tab 5：备份与维护（原独立挂在页面底部，现收归专属页签） —— */}
      {tab === "maintenance" && (
        <div className="-mt-3">
          <MaintenancePanel />
        </div>
      )}

      {/* 放大图表弹窗 */}
      {expandedChart && ops && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setExpandedChart(null)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl border border-line bg-surface p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-ink">
                  {expandedChart.title}（{range === "custom" ? "自定义区间" : range}）
                </h3>
                <p className="text-xs text-muted">移动鼠标可沿曲线逐点查看精确时间戳与指标值</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportData("csv")}
                  className="rounded-lg border border-line bg-bg px-3 py-1.5 text-xs font-medium text-ink-soft hover:border-primary hover:text-primary"
                >
                  导出 CSV
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedChart(null)}
                  className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted hover:text-ink"
                >
                  关闭
                </button>
              </div>
            </div>
            <Sparkline
              title={expandedChart.title}
              unit={expandedChart.unit}
              points={ops.series[expandedChart.key] ?? []}
              color={expandedChart.color}
              bucketSeconds={ops.bucketSeconds}
              expanded
            />
          </div>
        </div>
      )}
    </div>
  );
}
