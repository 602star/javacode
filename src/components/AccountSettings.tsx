"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function AccountSettings({
  initialNickname,
}: {
  initialNickname: string | null;
}) {
  const router = useRouter();
  const [openTab, setOpenTab] = useState<"" | "claim" | "profile" | "password">("");

  // 认领历史兑换码
  const [claimCode, setClaimCode] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimMsg, setClaimMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // 修改昵称
  const [nickname, setNickname] = useState(initialNickname ?? "");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // 修改密码
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const toggle = (tab: "claim" | "profile" | "password") => {
    setClaimMsg(null);
    setProfileMsg(null);
    setPwdMsg(null);
    setOpenTab((prev) => (prev === tab ? "" : tab));
  };

  async function handleClaim(e: React.FormEvent) {
    e.preventDefault();
    if (!claimCode.trim()) return;
    setClaimBusy(true);
    setClaimMsg(null);
    try {
      const res = await fetch("/api/user/claim-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: claimCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setClaimMsg({ ok: true, text: data.message || "认领成功" });
        setClaimCode("");
        router.refresh();
      } else {
        setClaimMsg({ ok: false, text: data.error || "认领失败" });
      }
    } catch {
      setClaimMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setClaimBusy(false);
    }
  }

  async function handleProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileBusy(true);
    setProfileMsg(null);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nickname }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setProfileMsg({ ok: true, text: "昵称已更新" });
        router.refresh();
      } else {
        setProfileMsg({ ok: false, text: data.error || "保存失败" });
      }
    } catch {
      setProfileMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setProfileBusy(false);
    }
  }

  async function handlePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPwdMsg({ ok: false, text: "两次输入的新密码不一致" });
      return;
    }
    setPwdBusy(true);
    setPwdMsg(null);
    try {
      const res = await fetch("/api/user/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setPwdMsg({ ok: true, text: data.message || "密码已修改" });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        setPwdMsg({ ok: false, text: data.error || "修改失败" });
      }
    } catch {
      setPwdMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setPwdBusy(false);
    }
  }

  const inputCls =
    "w-full rounded-lg border border-line bg-bg px-3.5 py-2 text-sm text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  return (
    <div className="mt-6 rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => toggle("claim")}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
            openTab === "claim"
              ? "bg-primary text-white"
              : "border border-line bg-bg text-ink-soft hover:border-primary hover:text-primary"
          }`}
        >
          🔑 认领历史兑换码
        </button>
        <button
          type="button"
          onClick={() => toggle("profile")}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
            openTab === "profile"
              ? "bg-primary text-white"
              : "border border-line bg-bg text-ink-soft hover:border-primary hover:text-primary"
          }`}
        >
          ✏️ 修改昵称
        </button>
        <button
          type="button"
          onClick={() => toggle("password")}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
            openTab === "password"
              ? "bg-primary text-white"
              : "border border-line bg-bg text-ink-soft hover:border-primary hover:text-primary"
          }`}
        >
          🔒 修改密码
        </button>
      </div>

      {openTab === "claim" && (
        <form onSubmit={handleClaim} className="mt-4 max-w-md space-y-3 border-t border-line pt-4">
          <p className="text-xs text-muted">
            如果此前未登录时使用过兑换码，可在此输入该兑换码，将凭证绑定到当前账号，方便跨设备找回。
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={claimCode}
              onChange={(e) => setClaimCode(e.target.value)}
              placeholder="输入曾使用过的兑换码"
              className={inputCls}
            />
            <button
              type="submit"
              disabled={claimBusy || !claimCode.trim()}
              className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              {claimBusy ? "认领中..." : "认领"}
            </button>
          </div>
          {claimMsg && (
            <p className={`text-xs ${claimMsg.ok ? "text-success" : "text-red-600"}`}>
              {claimMsg.text}
            </p>
          )}
        </form>
      )}

      {openTab === "profile" && (
        <form onSubmit={handleProfile} className="mt-4 max-w-md space-y-3 border-t border-line pt-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={32}
              placeholder="输入新昵称（留空则清除）"
              className={inputCls}
            />
            <button
              type="submit"
              disabled={profileBusy}
              className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              {profileBusy ? "保存中..." : "保存"}
            </button>
          </div>
          {profileMsg && (
            <p className={`text-xs ${profileMsg.ok ? "text-success" : "text-red-600"}`}>
              {profileMsg.text}
            </p>
          )}
        </form>
      )}

      {openTab === "password" && (
        <form method="post" onSubmit={handlePassword} className="mt-4 max-w-md space-y-3 border-t border-line pt-4">
          <input
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="当前密码"
            className={inputCls}
          />
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="新密码（至少 6 位）"
            className={inputCls}
          />
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="确认新密码"
            className={inputCls}
          />
          <button
            type="submit"
            disabled={pwdBusy}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            {pwdBusy ? "提交中..." : "更新密码"}
          </button>
          {pwdMsg && (
            <p className={`text-xs ${pwdMsg.ok ? "text-success" : "text-red-600"}`}>
              {pwdMsg.text}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
