"use client";

import { useState, useEffect, useCallback } from "react";
import { formatBytes } from "@/lib/format";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type Overview = {
  current: {
    version: string;
    commit: string;
    builtAt: string | null;
    platformKey: string;
    nodeVersion: string;
    updaterVersion: string;
  };
  managed: boolean;
  runtimeWritable: boolean;
  publicKeyCount: number;
  provider: {
    provider: string;
    repo: string;
    repoFromEnv?: boolean;
    channel: string;
    channelFromEnv?: boolean;
    tokenConfigured: boolean;
    tokenSource: string;
    dbTokenConfigured?: boolean;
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

const ACTIVE_PHASES = new Set(["checking", "downloading", "verifying", "extracting", "backing_up", "switching", "restarting", "probing"]);

function fmtTime(raw: string | null): string {
  if (!raw) return "-";
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleString("zh-CN", { hour12: false });
}

export default function SystemUpdates() {
  const { confirmDialog } = useAdminFeedback();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [cfgRepo, setCfgRepo] = useState("");
  const [cfgChannel, setCfgChannel] = useState<"stable" | "beta">("stable");
  const [cfgToken, setCfgToken] = useState("");
  const [savingCfg, setSavingCfg] = useState(false);
  const active = ACTIVE_PHASES.has(overview?.state.phase ?? "");

  const loadOverview = useCallback(async (signal: AbortSignal) => {
    const res = await fetch("/api/admin/updates/versions", { cache: "no-store", signal });
    if (!res.ok) throw new Error();
    const data = (await res.json()) as Overview;
    if (signal.aborted) return;
    setOverview(data);
    setCfgRepo((prev) => (prev ? prev : data.provider.repo || ""));
    setCfgChannel(data.provider.channel === "beta" ? "beta" : "stable");
    if (pendingId && data.state.taskId !== pendingId) {
      setPendingId(null);
      setMsg("");
      setErr("服务器已有其他任务，请查看最近任务记录。");
    } else if (pendingId && !ACTIVE_PHASES.has(data.state.phase)) {
      setPendingId(null);
      setMsg(data.state.phase === "completed" ? data.state.message : "");
      setCheck(null);
    }
    return data;
  }, [pendingId]);

  // 只以启动器持久化的任务结果为准。同版本重启、下载失败和自动回退也能结束轮询。
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let disconnectedAt = 0;
    const poll = async () => {
      try {
        const data = await loadOverview(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
        disconnectedAt = 0;
        if (!data || (!ACTIVE_PHASES.has(data.state.phase) && (!pendingId || data.state.taskId === pendingId))) return;
      } catch {
        if (controller.signal.aborted) return;
        disconnectedAt ||= Date.now();
        if ((!pendingId && !active) || Date.now() - disconnectedAt > 120000) {
          setPendingId(null);
          setErr("无法获取更新状态，请检查服务或重新登录后刷新页面。");
          setMsg("");
          return;
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [loadOverview, pendingId, active]);

  async function handleCheck() {
    setChecking(true);
    setCheck(null);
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
          !json.latestVersion ? "未找到可用的发布版本" : json.hasUpdate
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
    const ok = await confirmDialog({
      title: "确认下载并更新",
      message: `确认从 v${check.currentVersion} 更新至 v${check.latestVersion}？\n\n系统将验证签名与 SHA256，备份 SQLite 后重启。启动验证失败将回退程序，数据库不会自动还原。`,
      confirmText: "开始更新",
    });
    if (!ok) return;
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
        setPendingId(json.taskId);
      }
    } catch {
      setErr("请求失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback(version: string) {
    const ok = await confirmDialog({
      title: "确认回滚版本",
      message: `确认回滚至本地版本 v${version}？\n\n注意：若新版本已执行过不可逆的数据库结构变更，请先确认备份。确认继续？`,
      danger: true,
      confirmText: "确认回滚",
    });
    if (!ok) return;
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
        setMsg(`准备切换至 v${json.targetVersion}，等待服务重启...`);
        setPendingId(json.taskId);
      }
    } catch {
      setErr("请求中断，请刷新查看任务状态");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingCfg(true);
    setMsg("");
    setErr("");
    try {
      const payload: Record<string, unknown> = {};
      if (!overview?.provider.repoFromEnv) payload.repo = cfgRepo.trim();
      if (!overview?.provider.channelFromEnv) payload.channel = cfgChannel;
      if (cfgToken.trim()) payload.token = cfgToken.trim();
      const res = await fetch("/api/admin/updates/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error || "保存更新源配置失败");
      } else {
        setCfgToken("");
        setMsg("更新源配置已保存（Token 已使用 AES-256-GCM 加密存入数据库）");
        setOverview((prev) => (prev ? { ...prev, provider: json.provider } : prev));
        setShowConfig(false);
      }
    } catch {
      setErr("网络错误，保存配置失败");
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleClearDbToken() {
    const ok = await confirmDialog({
      title: "确认清除数据库 Token",
      message: "清除后，若未挂载 Docker Secret 文件或环境变量，将无法访问私有仓库 Release。",
      danger: true,
      confirmText: "确认清除",
    });
    if (!ok) return;
    setSavingCfg(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/updates/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearToken: true }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error || "清除失败");
      } else {
        setMsg("已清除数据库中保存的 Release Token");
        setOverview((prev) => (prev ? { ...prev, provider: json.provider } : prev));
      }
    } catch {
      setErr("网络错误，清除失败");
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleRestart() {
    const ok = await confirmDialog({
      title: "确认重启服务",
      message:
        "确认重启服务？重启期间网站将短暂中断数秒（需配合 Docker restart: unless-stopped）。",
      danger: true,
      confirmText: "确认重启",
    });
    if (!ok) return;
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
        setPendingId(json.taskId);
      } else {
        setErr(json.error || "重启失败");
      }
    } catch {
      setErr("请求中断，请刷新查看任务状态");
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
  const isRunning = active || Boolean(pendingId);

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
            onClick={() => {
              if (overview) {
                setCfgRepo(overview.provider.repo || "");
                setCfgChannel(overview.provider.channel === "beta" ? "beta" : "stable");
              }
              setShowConfig((v) => !v);
            }}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary"
          >
            ⚙️ 更新源配置
          </button>
          <button
            onClick={handleRestart}
            disabled={!overview.managed || busy || isRunning}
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
            {overview.provider.tokenConfigured
              ? overview.provider.tokenSource === "db"
                ? "已加密入库 (db)"
                : `已挂载 (${overview.provider.tokenSource})`
              : "未配置"}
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
            {!overview.managed ? "仅检查" : overview.runtimeWritable ? "可写 (就绪)" : "不可写"}
          </div>
          <div className="mt-1 truncate font-mono text-xs text-muted">
            {overview.managed ? "由镜像启动器管理" : "未启用 Docker 更新启动器"}
          </div>
        </div>
      </div>

      {(!overview.provider.repo || !overview.provider.tokenConfigured) && !showConfig && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <span>
            {!overview.provider.repo
              ? "尚未配置更新源仓库（owner/repo）。"
              : "尚未配置 GitHub Release 只读 Token（私有仓库拉取更新必填）。"}
            可直接点击右侧按钮在后台配置（Token 将使用 AES-256-GCM 加密保存在数据库中，无需宿主机 Secret 文件）。
          </span>
          <button
            type="button"
            onClick={() => setShowConfig(true)}
            className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700"
          >
            立即配置
          </button>
        </div>
      )}

      {showConfig && (
        <form
          onSubmit={handleSaveConfig}
          className="mt-5 rounded-2xl border border-line bg-surface p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">更新源与 Release Token 配置</h2>
              <p className="mt-0.5 text-xs text-muted">
                Token 仅需 GitHub 私有仓库 <code className="font-mono">contents:read</code> 只读权限，提交后使用 AES-256-GCM 加密写入 SQLite，绝不回传前端。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="text-xs text-muted hover:text-ink"
            >
              收起
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ink-soft">
                更新源仓库 (owner/repo)
              </label>
              <input
                type="text"
                value={cfgRepo}
                onChange={(e) => setCfgRepo(e.target.value)}
                disabled={Boolean(overview.provider.repoFromEnv)}
                placeholder="例如 602star/javacode"
                className="mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink disabled:opacity-60"
              />
              {overview.provider.repoFromEnv && (
                <p className="mt-1 text-xs text-muted">当前由环境变量 UPDATE_REPO 锁定</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-soft">更新渠道</label>
              <select
                value={cfgChannel}
                onChange={(e) => setCfgChannel(e.target.value === "beta" ? "beta" : "stable")}
                disabled={Boolean(overview.provider.channelFromEnv)}
                className="mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink disabled:opacity-60"
              >
                <option value="stable">稳定版 (stable)</option>
                <option value="beta">测试版 (beta)</option>
              </select>
              {overview.provider.channelFromEnv && (
                <p className="mt-1 text-xs text-muted">当前由环境变量 UPDATE_CHANNEL 锁定</p>
              )}
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-ink-soft">
                GitHub Release 只读 Token
                {overview.provider.tokenConfigured && (
                  <span className="ml-2 font-normal text-emerald-700">
                    （当前状态：
                    {overview.provider.tokenSource === "db"
                      ? "已加密保存在数据库，留空表示不修改"
                      : `由 ${overview.provider.tokenSource} 提供，优先级高于数据库`}
                    ）
                  </span>
                )}
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={cfgToken}
                onChange={(e) => setCfgToken(e.target.value)}
                placeholder={
                  overview.provider.dbTokenConfigured
                    ? "已保存（输入新 Token 可覆盖，留空保持不变）"
                    : "github_pat_... 或 ghp_..."
                }
                className="mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              {overview.provider.dbTokenConfigured && (
                <button
                  type="button"
                  onClick={handleClearDbToken}
                  disabled={savingCfg}
                  className="rounded-lg border border-red-300 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  清除数据库 Token
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowConfig(false)}
                className="rounded-lg border border-line px-3.5 py-1.5 text-sm text-ink-soft hover:text-ink"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={savingCfg}
                className="rounded-lg bg-primary px-4 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
              >
                {savingCfg ? "保存中..." : "保存配置"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* 检查结果面板 */}
      {check && (
        <div className="mt-5 rounded-2xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-ink">
                {!check.latestVersion ? "未找到可用的发布版本" : check.hasUpdate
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
                disabled={!overview.managed || !check.canAutoUpdate || busy || isRunning}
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
          默认保留 3 个版本。容器重建时请保留运行卷、数据卷和文件卷。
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
                  <th className="px-3 py-2">启动入口</th>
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
                        <span className="text-emerald-700">✓ 入口存在</span>
                      ) : (
                        <span className="text-red-600">✗ 缺少入口</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {!rel.isCurrent && rel.hasServerEntry && (
                        <button
                          onClick={() => void handleRollback(rel.version)}
                          disabled={!overview.managed || busy || isRunning}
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
