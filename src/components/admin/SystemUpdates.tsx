"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { formatBytes } from "@/lib/format";

type Overview = {
  current: {
    version: string;
    commit: string;
    builtAt: string | null;
    platformKey: string;
    nodeVersion: string;
    updaterVersion: string;
  };
  runtimeDir: string;
  runtimeWritable: boolean;
  runtimeError: string | null;
  publicKeyCount: number;
  provider: {
    provider: string;
    repo: string;
    channel: string;
    tokenConfigured: boolean;
    tokenSource: string;
  };
  installed: Array<{
    version: string;
    dirName: string;
    isCurrent: boolean;
    isPrevious: boolean;
    installedAt: string | null;
    commit: string | null;
    hasServerEntry: boolean;
  }>;
  state: UpdateState;
};

type UpdateState = {
  taskId: string | null;
  action: "apply" | "rollback" | "restart" | null;
  phase: string;
  progress: number;
  fromVersion: string | null;
  targetVersion: string | null;
  message: string;
  error: string | null;
  actor: string | null;
  startedAt: string | null;
  updatedAt: string;
  finishedAt: string | null;
  logs: Array<{ at: string; msg: string }>;
};

type CheckResult = {
  currentVersion: string;
  latestVersion: string | null;
  releaseName: string | null;
  releaseNotes: string;
  publishedAt: string | null;
  hasUpdate: boolean;
  canAutoUpdate: boolean;
  manualReason: string | null;
  assetName: string | null;
  assetSize: number | null;
  checkedAt: string;
};

const ACTIVE_PHASES = new Set(["checking", "downloading", "verifying", "extracting", "switching", "restarting"]);

function fmtTime(raw: string | null): string {
  if (!raw) return "-";
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleString("zh-CN", { hour12: false });
}

export default function SystemUpdates() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [waitingRestartTarget, setWaitingRestartTarget] = useState<string | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/updates/versions");
      if (res.ok) {
        const data = (await res.json()) as Overview;
        setOverview(data);
        return data;
      }
    } finally {
      setLoading(false);
    }
    return null;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/updates/versions");
        if (active && res.ok) {
          setOverview((await res.json()) as Overview);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (pollTimer.current) clearInterval(pollTimer.current);
    };
  }, []);

  // 任务执行中或等待重启时轮询状态与 /api/version
  useEffect(() => {
    const isTaskRunning = overview?.state && ACTIVE_PHASES.has(overview.state.phase);
    if (!isTaskRunning && !waitingRestartTarget) {
      if (pollTimer.current) {
        clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
      return;
    }

    if (pollTimer.current) return;
    pollTimer.current = setInterval(async () => {
      try {
        if (waitingRestartTarget || overview?.state.phase === "restarting") {
          const vRes = await fetch("/api/version", { cache: "no-store" });
          if (vRes.ok) {
            const vData = (await vRes.json()) as { version: string };
            const target = waitingRestartTarget || overview?.state.targetVersion;
            if (!target || vData.version === target) {
              setWaitingRestartTarget(null);
              setMsg(`服务已重启并正常运行（当前版本 v${vData.version}）`);
              await loadOverview();
              return;
            }
          }
        } else {
          await loadOverview();
        }
      } catch {
        // 容器重启短暂断连属于正常现象，继续轮询
      }
    }, 2000);

    return () => {
      if (pollTimer.current) {
        clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
    };
  }, [overview?.state, waitingRestartTarget, loadOverview]);

  async function handleCheck() {
    setChecking(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/updates/check");
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error || "检查更新失败");
      } else {
        setCheck(json as CheckResult);
        setMsg(
          json.hasUpdate
            ? `发现新版本 v${json.latestVersion}`
            : `当前 v${json.currentVersion} 已是最新版本`
        );
      }
    } catch {
      setErr("网络错误，无法连接检查更新接口");
    } finally {
      setChecking(false);
    }
  }

  async function handleApply() {
    if (!check?.latestVersion) return;
    if (
      !confirm(
        `确认从 v${check.currentVersion} 更新至 v${check.latestVersion}？\n\n系统将在校验签名与 SHA256 后自动切换版本并重启容器（约中断数秒）。`
      )
    ) {
      return;
    }
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/updates/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: check.latestVersion, confirm: true }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error || "启动更新失败");
      } else {
        setMsg(`更新任务已启动 (${json.taskId})，正在后台执行...`);
        setWaitingRestartTarget(check.latestVersion);
        await loadOverview();
      }
    } catch {
      setErr("请求失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback(version: string) {
    if (
      !confirm(
        `确认回滚至本地版本 v${version}？\n\n注意：若新版本已执行过不可逆的数据库结构变更，请先确认备份。确认继续？`
      )
    ) {
      return;
    }
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/updates/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version, confirm: true }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error || "回滚失败");
      } else {
        setMsg(`已切换至 v${json.targetVersion}，等待服务重启...`);
        setWaitingRestartTarget(json.targetVersion);
        await loadOverview();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRestart() {
    if (!confirm("确认重启服务？重启期间网站将短暂中断数秒（需配合 Docker restart: unless-stopped）。")) {
      return;
    }
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/system/restart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const json = await res.json();
      if (res.ok) {
        setMsg("服务正在重启，页面将自动检测恢复...");
        setWaitingRestartTarget(overview?.current.version || "restart");
      } else {
        setErr(json.error || "重启失败");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading && !overview) {
    return <p className="text-sm text-muted">加载中...</p>;
  }
  if (!overview) {
    return <p className="text-sm text-red-600">加载失败，请刷新重试。</p>;
  }

  const st = overview.state;
  const isRunning = ACTIVE_PHASES.has(st.phase);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">系统更新</h1>
          <p className="mt-1 text-sm text-muted">
            私有 GitHub Release 签名校验更新、原子版本切换与历史版本回滚
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleCheck}
            disabled={checking || isRunning}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
          >
            {checking ? "检查中..." : "🔍 检查更新"}
          </button>
          <button
            onClick={handleRestart}
            disabled={busy || isRunning}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            🔄 重启服务
          </button>
        </div>
      </div>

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

      {/* 当前状态卡片 */}
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-sm text-muted">当前运行版本</div>
          <div className="mt-2 font-display text-2xl font-semibold text-ink">
            v{overview.current.version}
          </div>
          <div className="mt-1 font-mono text-xs text-muted">
            {overview.current.platformKey} · {overview.current.commit.slice(0, 8)}
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-sm text-muted">更新源配置</div>
          <div className="mt-2 truncate font-mono text-sm font-semibold text-ink">
            {overview.provider.repo || "未配置仓库"}
          </div>
          <div className="mt-1 text-xs text-muted">
            渠道：{overview.provider.channel} · Token：
            {overview.provider.tokenConfigured ? `已挂载 (${overview.provider.tokenSource})` : "未配置"}
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-sm text-muted">供应链验签</div>
          <div className="mt-2 text-lg font-semibold text-ink">
            {overview.publicKeyCount > 0 ? `已配置 ${overview.publicKeyCount} 个公钥` : "未配置公钥"}
          </div>
          <div className="mt-1 text-xs text-muted">Ed25519 Manifest 签名 + SHA256</div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-sm text-muted">持久化运行目录</div>
          <div className="mt-2 text-lg font-semibold text-ink">
            {overview.runtimeWritable ? "可写 (就绪)" : "不可写"}
          </div>
          <div className="mt-1 truncate font-mono text-xs text-muted" title={overview.runtimeDir}>
            {overview.runtimeDir}
          </div>
        </div>
      </div>

      {!overview.provider.repo && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          尚未配置更新源仓库（owner/repo）。请前往{" "}
          <Link href="/admin/settings" className="underline">
            站点设置 → 系统更新
          </Link>{" "}
          或通过环境变量 <code className="font-mono">UPDATE_REPO</code> 配置，并通过 Docker Secret 文件挂载只读{" "}
          <code className="font-mono">RELEASE_TOKEN_FILE</code>。
        </div>
      )}

      {/* 检查结果面板 */}
      {check && (
        <div className="mt-5 rounded-2xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-ink">
                {check.hasUpdate
                  ? `发现新版本：v${check.latestVersion}`
                  : `当前 v${check.currentVersion} 已是最新`}
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                发布时间：{fmtTime(check.publishedAt)}
                {check.assetName && check.assetSize != null && (
                  <span className="ml-2 font-mono">
                    · {check.assetName} ({formatBytes(check.assetSize)})
                  </span>
                )}
              </p>
            </div>
            {check.hasUpdate && (
              <button
                onClick={handleApply}
                disabled={!check.canAutoUpdate || busy || isRunning}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
              >
                ⬇️ 立即下载并更新至 v{check.latestVersion}
              </button>
            )}
          </div>

          {check.manualReason && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              无法自动更新：{check.manualReason}
            </div>
          )}

          {check.releaseNotes && (
            <pre className="mt-3 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-bg p-3 text-xs text-ink-soft">
              {check.releaseNotes}
            </pre>
          )}
        </div>
      )}

      {/* 任务执行进度面板 */}
      {st.taskId && (
        <div className="mt-5 rounded-2xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-ink">
                最近更新任务 ({st.action}) · {st.phase}
              </h2>
              <p className="text-xs text-muted">
                {st.message}
                {st.fromVersion && st.targetVersion && (
                  <span className="ml-2 font-mono">
                    (v{st.fromVersion} → v{st.targetVersion})
                  </span>
                )}
              </p>
            </div>
            <span className="font-mono text-sm font-semibold text-primary">{st.progress}%</span>
          </div>

          <div className="mt-3 h-2 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full rounded-full transition-all ${
                st.phase === "failed" ? "bg-red-500" : "bg-primary"
              }`}
              style={{ width: `${Math.min(100, Math.max(0, st.progress))}%` }}
            />
          </div>

          {st.error && (
            <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 font-mono text-xs text-red-600">
              {st.error}
            </div>
          )}

          {st.logs.length > 0 && (
            <div className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-xl border border-line bg-bg p-3 font-mono text-[11px] text-muted">
              {st.logs.map((l, idx) => (
                <div key={idx}>
                  <span className="opacity-70">[{fmtTime(l.at)}]</span> {l.msg}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 本地已安装版本与回滚 */}
      <div className="mt-6 rounded-2xl border border-line bg-surface p-5">
        <h2 className="font-display text-base font-semibold text-ink">本地已安装版本与回滚</h2>
        <p className="mt-0.5 text-xs text-muted">
          持久化于 <code className="font-mono">{overview.runtimeDir}/releases</code>，默认保留最近 3 个版本；容器重建时保留 Volume 即保留已安装版本。
        </p>

        {overview.installed.length === 0 ? (
          <p className="mt-4 text-sm text-muted">
            当前为本地开发模式或尚未通过 Docker 持久化启动器初始化版本目录。
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-bg text-left text-xs text-muted">
                <tr>
                  <th className="px-3 py-2">版本</th>
                  <th className="px-3 py-2">状态</th>
                  <th className="px-3 py-2">安装时间</th>
                  <th className="px-3 py-2">完整性</th>
                  <th className="px-3 py-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {overview.installed.map((rel) => (
                  <tr key={rel.dirName}>
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold text-ink">
                      v{rel.version}
                    </td>
                    <td className="px-3 py-2.5">
                      {rel.isCurrent && (
                        <span className="mr-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-700">
                          当前运行
                        </span>
                      )}
                      {rel.isPrevious && (
                        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-700">
                          上一版本
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted">{fmtTime(rel.installedAt)}</td>
                    <td className="px-3 py-2.5 text-xs">
                      {rel.hasServerEntry ? (
                        <span className="text-emerald-700">✓ server.js 完整</span>
                      ) : (
                        <span className="text-red-600">✗ 缺少入口</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {!rel.isCurrent && rel.hasServerEntry && (
                        <button
                          onClick={() => void handleRollback(rel.version)}
                          disabled={busy || isRunning}
                          className="rounded-lg border border-line px-3 py-1 text-xs text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
                        >
                          回滚到此版本
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
