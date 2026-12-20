"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type AlertEvent = {
  id: number;
  rule_key: string;
  status: "firing" | "acknowledged" | "resolved" | "silenced";
  severity: string;
  started_at: string;
  resolved_at: string | null;
  silenced_until: string | null;
  last_value: number | null;
  threshold: number | null;
  summary: string;
  dedupe_count: number;
  acked_by: string | null;
};

type AlertRule = {
  id: number;
  rule_key: string;
  name: string;
  enabled: number;
  metric_key: string;
  operator: string;
  threshold: number;
  recovery_threshold: number | null;
  window_seconds: number;
  for_seconds: number;
  severity: string;
  cooldown_seconds: number;
  description: string | null;
};

type Delivery = {
  id: number;
  event_id: number | null;
  channel: string;
  event_kind: string;
  attempt: number;
  status: "pending" | "sent" | "failed";
  http_status: number | null;
  last_error_code: string | null;
  last_error_message: string | null;
  summary: string | null;
  created_at: string;
  sent_at: string | null;
};

type AlertsPayload = {
  firingCount: number;
  barkEnabled: boolean;
  barkConfigured: boolean;
  barkUrl: string;
  events: AlertEvent[];
  rules: AlertRule[];
  deliveries: Delivery[];
};

function fmtTime(raw: string | null): string {
  if (!raw) return "-";
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleString("zh-CN", { hour12: false });
}

export default function AlertsCenter() {
  const { toast } = useAdminFeedback();
  const [tab, setTab] = useState<"events" | "rules" | "deliveries">("events");
  const [data, setData] = useState<AlertsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [editingRule, setEditingRule] = useState<AlertRule | null>(null);
  const [editThreshold, setEditThreshold] = useState("");
  const [editRecovery, setEditRecovery] = useState("");
  const [editCooldown, setEditCooldown] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/ops/alerts");
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setData(json.data ?? null);
      } else {
        setErr(json.error || "加载告警数据失败");
      }
    } catch {
      setErr("网络错误，无法加载告警数据");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/ops/alerts");
        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok) {
          setData(json.data ?? null);
        } else {
          setErr(json.error || "加载告警数据失败");
        }
      } catch {
        if (active) setErr("网络错误，无法加载告警数据");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function testBark() {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/ops/alerts/bark-test", { method: "POST" });
      const json = await res.json();
      if (json.ok) {
        setMsg(`Bark 测试推送成功：${json.message}`);
      } else {
        setErr(`Bark 测试失败 (${json.errorCode ?? res.status})：${json.message}`);
      }
      await load();
    } catch {
      setErr("网络错误，无法请求 Bark 测试接口");
    } finally {
      setBusy(false);
    }
  }

  async function evaluateNow() {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/ops/alerts", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg(`规则评估完成：${json.data?.summary ?? "OK"}`);
        await load();
      } else {
        const errMsg = json.error || "评估失败";
        setErr(errMsg);
        toast(errMsg, "error");
      }
    } catch {
      setErr("网络错误，规则评估失败");
      toast("网络错误，规则评估失败", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleEventAction(id: number, action: "ack" | "silence" | "resolve") {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch(`/api/admin/ops/alerts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, silenceMinutes: 60 }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg(`告警 #${id} 已执行 ${action}`);
        await load();
      } else {
        const errMsg = json.error || "操作失败";
        setErr(errMsg);
        toast(errMsg, "error");
      }
    } catch {
      setErr("网络错误，操作失败");
      toast("网络错误，操作失败", "error");
    } finally {
      setBusy(false);
    }
  }

  async function toggleRule(rule: AlertRule) {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/ops/alerts/rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rule.id, enabled: rule.enabled === 0 }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(`规则「${rule.name}」已${rule.enabled === 0 ? "开启" : "停用"}`);
        await load();
      } else {
        const errMsg = json.error || "切换规则状态失败";
        setErr(errMsg);
        toast(errMsg, "error");
      }
    } catch {
      setErr("网络错误，切换规则状态失败");
      toast("网络错误，切换规则状态失败", "error");
    } finally {
      setBusy(false);
    }
  }

  function startEdit(rule: AlertRule) {
    setEditingRule(rule);
    setEditThreshold(String(rule.threshold));
    setEditRecovery(rule.recovery_threshold != null ? String(rule.recovery_threshold) : "");
    setEditCooldown(String(rule.cooldown_seconds));
  }

  async function saveRuleEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRule) return;
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/admin/ops/alerts/rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingRule.id,
          threshold: Number(editThreshold),
          recovery_threshold: editRecovery.trim() === "" ? null : Number(editRecovery),
          cooldown_seconds: Number(editCooldown),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg(`规则「${editingRule.name}」已更新`);
        toast(`规则「${editingRule.name}」已更新`);
        setEditingRule(null);
        await load();
      } else {
        const errMsg = json.error || "保存规则失败";
        setErr(errMsg);
        toast(errMsg, "error");
      }
    } catch {
      setErr("网络错误，保存规则失败");
      toast("网络错误，保存规则失败", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">告警中心</h1>
          <p className="mt-1 text-sm text-muted">
            阈值规则评估、去重冷却、迟滞恢复与 Bark 服务端推送闭环
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={evaluateNow}
            disabled={busy}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            立即评估规则
          </button>
          <button
            onClick={testBark}
            disabled={busy}
            className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
          >
            🔔 测试 Bark 推送
          </button>
        </div>
      </div>

      {/* Bark 通道状态条 */}
      {data && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                data.firingCount > 0 ? "bg-red-100 text-red-600" : "bg-emerald-100 text-emerald-700"
              }`}
            >
              {data.firingCount > 0 ? `触发中：${data.firingCount} 条` : "当前无活跃告警"}
            </span>
            <span className="text-xs text-muted">
              Bark 通道：
              <strong className="text-ink">
                {data.barkEnabled ? "已启用" : "未启用"} / {data.barkConfigured ? "Key 已配置" : "Key 未配置"}
              </strong>
              <span className="ml-2 font-mono">({data.barkUrl})</span>
            </span>
          </div>
          <Link href="/admin/settings#monitor" className="text-xs text-primary hover:underline">
            前往站点设置配置 Bark Key →
          </Link>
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

      {/* Tab 切换 */}
      <div className="mt-5 flex gap-2 border-b border-line pb-3">
        {[
          { key: "events", label: `告警事件 (${data?.events.length ?? 0})` },
          { key: "rules", label: `告警规则 (${data?.rules.length ?? 0})` },
          { key: "deliveries", label: `Bark 投递记录 (${data?.deliveries.length ?? 0})` },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key as "events" | "rules" | "deliveries")}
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

      {loading && !data ? (
        <p className="mt-6 text-sm text-muted">加载中...</p>
      ) : !data ? (
        <p className="mt-6 text-sm text-red-600">加载失败</p>
      ) : tab === "events" ? (
        <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-bg text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="px-4 py-2.5">级别</th>
                  <th className="px-4 py-2.5">摘要</th>
                  <th className="px-4 py-2.5">首次触发</th>
                  <th className="px-4 py-2.5">去重次数</th>
                  <th className="px-4 py-2.5">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.events.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      暂无告警事件
                    </td>
                  </tr>
                ) : (
                  data.events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                            ev.status === "firing"
                              ? "bg-red-100 text-red-600"
                              : ev.status === "resolved"
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">{ev.severity}</td>
                      <td className="px-4 py-2.5 text-ink">{ev.summary}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                        {fmtTime(ev.started_at)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-muted">{ev.dedupe_count}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {ev.status !== "resolved" && (
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => void handleEventAction(ev.id, "ack")}
                              disabled={busy}
                              className="rounded border border-line px-2 py-0.5 text-xs hover:border-primary hover:text-primary"
                            >
                              确认
                            </button>
                            <button
                              onClick={() => void handleEventAction(ev.id, "silence")}
                              disabled={busy}
                              className="rounded border border-line px-2 py-0.5 text-xs hover:border-primary hover:text-primary"
                            >
                              静默1h
                            </button>
                            <button
                              onClick={() => void handleEventAction(ev.id, "resolve")}
                              disabled={busy}
                              className="rounded border border-line px-2 py-0.5 text-xs hover:border-primary hover:text-primary"
                            >
                              关闭
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === "rules" ? (
        <div className="mt-4 space-y-3">
          {editingRule && (
            <form
              onSubmit={saveRuleEdit}
              className="rounded-2xl border border-primary/40 bg-surface p-4"
            >
              <div className="font-medium text-ink">编辑规则：{editingRule.name}</div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-xs text-muted">
                  触发阈值
                  <input
                    type="number"
                    step="any"
                    value={editThreshold}
                    onChange={(e) => setEditThreshold(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-ink"
                  />
                </label>
                <label className="text-xs text-muted">
                  恢复阈值（迟滞防抖，可空）
                  <input
                    type="number"
                    step="any"
                    value={editRecovery}
                    onChange={(e) => setEditRecovery(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-ink"
                  />
                </label>
                <label className="text-xs text-muted">
                  冷却时间（秒，60-86400）
                  <input
                    type="number"
                    min={60}
                    max={86400}
                    value={editCooldown}
                    onChange={(e) => setEditCooldown(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-ink"
                  />
                </label>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-primary px-4 py-1.5 text-xs font-medium text-white"
                >
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRule(null)}
                  className="rounded-lg border border-line px-4 py-1.5 text-xs text-ink-soft"
                >
                  取消
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-bg text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5">启用</th>
                    <th className="px-4 py-2.5">规则名称</th>
                    <th className="px-4 py-2.5">指标</th>
                    <th className="px-4 py-2.5">阈值 / 恢复</th>
                    <th className="px-4 py-2.5">持续 / 冷却</th>
                    <th className="px-4 py-2.5">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.rules.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5">
                        <button
                          onClick={() => void toggleRule(r)}
                          disabled={busy}
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            r.enabled ? "bg-emerald-100 text-emerald-700" : "bg-line text-muted"
                          }`}
                        >
                          {r.enabled ? "已开启" : "已停用"}
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-ink">{r.name}</div>
                        <div className="text-xs text-muted">{r.description}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink-soft">
                        {r.metric_key}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink">
                        {r.operator} {r.threshold}
                        {r.recovery_threshold != null && (
                          <span className="ml-1 text-muted">/ 恢复 {r.recovery_threshold}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                        持续 {r.for_seconds}s · 冷却 {r.cooldown_seconds}s
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          onClick={() => startEdit(r)}
                          className="rounded border border-line px-2.5 py-1 text-xs text-ink-soft hover:border-primary hover:text-primary"
                        >
                          编辑
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-bg text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5">时间</th>
                  <th className="px-4 py-2.5">类型</th>
                  <th className="px-4 py-2.5">状态 / HTTP</th>
                  <th className="px-4 py-2.5">尝试</th>
                  <th className="px-4 py-2.5">内容 / 错误详情</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.deliveries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      暂无 Bark 投递记录
                    </td>
                  </tr>
                ) : (
                  data.deliveries.map((d) => (
                    <tr key={d.id}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                        {fmtTime(d.created_at)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">{d.event_kind}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                            d.status === "sent"
                              ? "bg-emerald-100 text-emerald-700"
                              : d.status === "failed"
                                ? "bg-red-100 text-red-600"
                                : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {d.status}
                        </span>
                        {d.http_status != null && (
                          <span className="ml-1.5 font-mono text-xs text-muted">
                            HTTP {d.http_status}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-muted">{d.attempt}</td>
                      <td className="px-4 py-2.5 text-xs text-ink-soft">
                        <div>{d.summary}</div>
                        {d.last_error_message && (
                          <div className="mt-0.5 font-mono text-red-600">
                            [{d.last_error_code}] {d.last_error_message}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
