"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";

type AdminRow = {
  id: number;
  username: string;
  role: "super" | "admin" | "support";
  status: "active" | "disabled";
  created_at: string;
  last_login_at: string | null;
  last_login_ip: string | null;
};

const inputCls =
  "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none";

export default function AdminsManager({ me }: { me: number }) {
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"super" | "admin" | "support">("admin");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/admins");
      const data = await res.json();
      return data.admins || [];
    },
    [],
    setAdmins
  );

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    const res = await fetch("/api/admin/admins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, role }),
    });
    const data = await res.json();
    if (res.ok) {
      setUsername("");
      setPassword("");
      setRole("admin");
      setMsg(`已添加管理员「${username}」`);
      load();
    } else {
      setErr(data.error || "添加失败");
    }
  }

  async function patch(a: AdminRow, body: object, okMsg: string) {
    setMsg("");
    setErr("");
    const res = await fetch(`/api/admin/admins/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (res.ok) {
      setMsg(okMsg);
      load();
    } else {
      setErr(data.error || "操作失败");
    }
  }

  function toggleStatus(a: AdminRow) {
    const next = a.status === "active" ? "disabled" : "active";
    const label = next === "disabled" ? "停用" : "启用";
    if (!confirm(`确定${label}管理员「${a.username}」？`)) return;
    patch(a, { status: next }, `已${label}「${a.username}」`);
  }

  function changeRole(a: AdminRow) {
    const next = a.role === "super" ? "admin" : "super";
    const label = next === "super" ? "设为超级管理员" : "降为普通管理员";
    if (!confirm(`确定将「${a.username}」${label}？`)) return;
    patch(a, { role: next }, `「${a.username}」已${label}`);
  }

  function resetPassword(a: AdminRow) {
    const pwd = prompt(`为「${a.username}」设置新密码（至少 6 位）：`);
    if (pwd === null) return;
    if (pwd.length < 6) {
      setErr("密码至少 6 位");
      return;
    }
    patch(a, { password: pwd }, `已重置「${a.username}」的密码`);
  }

  async function remove(a: AdminRow) {
    if (!confirm(`确定删除管理员「${a.username}」？\n\n该账号将立即无法登录。`)) return;
    setMsg("");
    setErr("");
    const res = await fetch(`/api/admin/admins/${a.id}`, { method: "DELETE" });
    const data = await res.json();
    if (res.ok) {
      setMsg(`已删除「${a.username}」`);
      load();
    } else {
      setErr(data.error || "删除失败");
    }
  }

  const superCount = admins.filter(
    (a) => a.role === "super" && a.status === "active"
  ).length;

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold text-ink">管理员管理</h1>
      <p className="mt-1 text-sm text-muted">
        管理后台登录账号与权限。超级管理员可管理他人、修改站点设置、查看审计日志。
      </p>

      {superCount <= 1 && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          当前只有 {superCount} 个启用的超级管理员。建议再添加一个，避免唯一超管无法登录时无人可恢复权限。
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-[380px_1fr]">
        {/* —— 添加 —— */}
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-medium text-ink">➕ 添加管理员</h2>
          <form onSubmit={add} className="mt-4 space-y-3">
            <div>
              <label htmlFor="adm-username" className="mb-1 block text-sm text-ink-soft">
                用户名
              </label>
              <input
                id="adm-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="字母、数字、_ . -"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="adm-password" className="mb-1 block text-sm text-ink-soft">
                密码（至少 6 位）
              </label>
              <input
                id="adm-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="adm-role" className="mb-1 block text-sm text-ink-soft">
                角色
              </label>
              <select
                id="adm-role"
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as "super" | "admin" | "support")
                }
                className={inputCls}
              >
                <option value="admin">普通管理员（日常运营）</option>
                <option value="support">售后客服（仅查单/审续期/补发凭证）</option>
                <option value="super">超级管理员（全部权限）</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={!username.trim() || password.length < 6}
              className="w-full rounded-lg bg-primary py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              添加
            </button>
          </form>
          {msg && <div className="mt-3 text-sm text-success">{msg}</div>}
          {err && <div className="mt-3 text-sm text-red-600">{err}</div>}
        </div>

        {/* —— 列表 —— */}
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-medium text-ink">👤 管理员列表（{admins.length}）</h2>
          <div className="mt-4 space-y-2">
            {loading ? (
              <div className="text-sm text-muted">加载中...</div>
            ) : (
              admins.map((a) => {
                const isMe = a.id === me;
                const disabled = a.status !== "active";
                return (
                  <div
                    key={a.id}
                    className={`rounded-lg border border-line px-3 py-3 ${
                      disabled ? "opacity-60" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-ink">
                            {a.username}
                          </span>
                          {a.role === "super" && (
                            <span className="rounded bg-primary-soft px-1.5 py-0.5 text-xs font-medium text-primary">
                              超管
                            </span>
                          )}
                          {a.role === "support" && (
                            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-700">
                              售后客服
                            </span>
                          )}
                          {isMe && (
                            <span className="rounded bg-line px-1.5 py-0.5 text-xs text-muted">
                              当前登录
                            </span>
                          )}
                          {disabled && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-700">
                              已停用
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-muted">
                          创建于 {a.created_at}
                          {a.last_login_at
                            ? ` · 最近登录 ${a.last_login_at}${a.last_login_ip ? ` (${a.last_login_ip})` : ""}`
                            : " · 从未登录"}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-3 text-sm">
                        <button
                          onClick={() => resetPassword(a)}
                          className="text-ink-soft hover:text-primary hover:underline"
                        >
                          重置密码
                        </button>
                        <button
                          onClick={() => changeRole(a)}
                          disabled={isMe}
                          title={isMe ? "不能修改自己的角色" : undefined}
                          className="text-ink-soft hover:text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {a.role === "super" ? "降为普通" : "设为超管"}
                        </button>
                        <button
                          onClick={() => toggleStatus(a)}
                          disabled={isMe}
                          title={isMe ? "不能停用当前登录的账号" : undefined}
                          className="text-ink-soft hover:text-amber-600 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {disabled ? "启用" : "停用"}
                        </button>
                        <button
                          onClick={() => remove(a)}
                          disabled={isMe}
                          title={isMe ? "不能删除当前登录的账号" : undefined}
                          className="text-red-500 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}