"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SETTING_FIELDS, SETTING_DEFAULTS } from "@/lib/site-defaults";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

export default function SettingsForm() {
  const router = useRouter();
  const { toast, confirmDialog } = useAdminFeedback();
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({
    ...SETTING_DEFAULTS,
  });
  const [savedValues, setSavedValues] = useState<Record<string, string>>({
    ...SETTING_DEFAULTS,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  // 测试邮件
  const [testTo, setTestTo] = useState("");
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState("");
  const [testErr, setTestErr] = useState("");

  useEffect(() => {
    fetch("/api/admin/settings")
      .then((r) => r.json())
      .then((d) => {
        const merged = { ...SETTING_DEFAULTS, ...(d.settings ?? {}) };
        setValues(merged);
        setSavedValues(merged);
        setLoading(false);
      })
      .catch(() => {
        setError("加载设置失败");
        setLoading(false);
      });
  }, []);

  const isDirty = useMemo(
    () => !loading && JSON.stringify(values) !== JSON.stringify(savedValues),
    [loading, values, savedValues]
  );

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const groups = useMemo(() => {
    const map = new Map<string, typeof SETTING_FIELDS>();
    for (const f of SETTING_FIELDS) {
      const list = map.get(f.group) ?? [];
      list.push(f);
      map.set(f.group, list);
    }
    return Array.from(map.entries());
  }, []);

  function set(key: string, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  async function upload(key: string, file: File) {
    setUploading(key);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok) set(key, data.url);
      else setError(data.error || "上传失败");
    } catch {
      setError("上传失败，请重试");
    } finally {
      setUploading(null);
    }
  }

  async function save() {
    setSaving(true);
    setMsg("");
    setError("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await res.json();
      if (res.ok) {
        const merged = { ...SETTING_DEFAULTS, ...(data.settings ?? {}) };
        setMsg("已保存，前台立即生效");
        setValues(merged);
        setSavedValues(merged);
        toast("站点设置已保存并立即生效");
        router.refresh();
      } else {
        setError(data.error || "保存失败");
      }
    } catch {
      setError("网络错误");
    } finally {
      setSaving(false);
    }
  }

  const inputCls =
    "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  // 发送测试邮件（用当前已保存的后台配置，不再另填）
  async function sendTest() {
    setTesting(true);
    setTestMsg("");
    setTestErr("");
    try {
      const res = await fetch("/api/admin/mail-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: testTo }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setTestMsg(`发送成功，请查收 ${testTo}（若未收到请检查垃圾箱）`);
      } else if (data.result === "failed") {
        setTestErr("发送失败，请到「邮件发件箱」查看具体错误");
      } else {
        setTestErr(data.error || "发送失败");
      }
    } catch {
      setTestErr("网络错误");
    } finally {
      setTesting(false);
    }
  }

  async function handleImportFile(file: File) {
    let parsed: unknown;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch {
      toast("导入失败：文件不是有效的 JSON", "error");
      return;
    }

    const ok = await confirmDialog({
      title: "导入站点配置 JSON",
      message:
        "确定使用该文件覆盖当前站点设置？\n\n注：文件中留空或脱敏的敏感密钥（SMTP 密码、发卡密钥、Bark Key）会自动跳过，不会覆盖现有密钥。",
      confirmText: "确认导入",
    });
    if (!ok) return;

    setImporting(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const merged = { ...SETTING_DEFAULTS, ...(data.settings ?? {}) };
        setValues(merged);
        setSavedValues(merged);
        toast(`已导入 ${data.updated ?? 0} 项站点设置并立即生效`);
        router.refresh();
      } else {
        toast(data.error || "导入失败", "error");
      }
    } catch {
      toast("网络错误，导入失败", "error");
    } finally {
      setImporting(false);
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  if (loading) {
    return <p className="text-sm text-muted">加载中...</p>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">站点设置</h1>
          <p className="mt-1 text-sm text-muted">
            站点名称、首页文案、页脚与联系方式、站长验证与第三方统计等，保存后前台立即生效。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/admin/settings?export=json"
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            📤 导出配置 JSON（已脱敏）
          </a>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
            }}
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => importInputRef.current?.click()}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            {importing ? "导入中..." : "📥 导入配置 JSON"}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? "保存中..." : isDirty ? "保存设置 *" : "保存设置"}
          </button>
        </div>
      </div>

      <div className="mt-6 space-y-6">
        {groups.map(([group, fields]) => (
          <div
            key={group}
            className="rounded-2xl border border-line bg-surface p-5"
          >
            <h2 className="font-display text-base font-semibold text-ink">
              {group}
            </h2>
            <div className="mt-4 space-y-4">
              {fields.map((f) => (
                <div key={f.key}>
                  <label htmlFor={`setting-${f.key}`} className="mb-1 block text-sm font-medium text-ink">
                    {f.label}
                  </label>
                  {f.hint && (
                    <p className="mb-1 text-xs text-muted">{f.hint}</p>
                  )}

                  {f.type === "textarea" ? (
                    <textarea
                      id={`setting-${f.key}`}
                      value={values[f.key] ?? ""}
                      onChange={(e) => set(f.key, e.target.value)}
                      rows={3}
                      className={inputCls}
                    />
                  ) : f.type === "password" ? (
                    <input
                      id={`setting-${f.key}`}
                      type="password"
                      value={values[f.key] === "__SET__" ? "" : values[f.key] ?? ""}
                      onChange={(e) => set(f.key, e.target.value)}
                      autoComplete="new-password"
                      placeholder={
                        values[f.key] === "__SET__"
                          ? "已设置（留空则不修改）"
                          : "邮箱授权码 / 密码"
                      }
                      className={inputCls}
                    />
                  ) : f.type === "select" ? (
                    <select
                      id={`setting-${f.key}`}
                      value={values[f.key] ?? f.options?.[0]?.value ?? ""}
                      onChange={(e) => set(f.key, e.target.value)}
                      className={inputCls}
                    >
                      {(f.options ?? []).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : f.type === "bool" ? (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={values[f.key] === "true"}
                        onChange={(e) =>
                          set(f.key, e.target.checked ? "true" : "false")
                        }
                        aria-label={f.label}
                        className="h-4 w-4 rounded border-line"
                      />
                      <span className="text-sm text-ink-soft">
                        {values[f.key] === "true" ? "已开启" : "已关闭"}
                      </span>
                    </label>
                  ) : f.type === "image" ? (
                    <div className="flex items-center gap-3">
                      {values[f.key] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={values[f.key]}
                          alt=""
                          className="h-16 w-16 rounded border border-line object-cover"
                        />
                      ) : (
                        <span className="flex h-16 w-16 items-center justify-center rounded border border-dashed border-line text-xs text-muted">
                          无
                        </span>
                      )}
                      <div className="flex-1 space-y-2">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                          aria-label={`上传${f.label}`}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) upload(f.key, file);
                            e.target.value = "";
                          }}
                          disabled={uploading === f.key}
                          className="block w-full text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
                        />
                        <div className="flex gap-2">
                          <input
                            value={values[f.key] ?? ""}
                            onChange={(e) => set(f.key, e.target.value)}
                            placeholder="或填写图片路径 /covers/xxx.png"
                            aria-label={`${f.label}路径`}
                            className={inputCls}
                          />
                          {values[f.key] && (
                            <button
                              type="button"
                              onClick={() => set(f.key, "")}
                              className="shrink-0 rounded-lg border border-line px-3 text-xs text-ink-soft hover:border-red-300 hover:text-red-600"
                            >
                              清除
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <input
                      id={`setting-${f.key}`}
                      value={values[f.key] ?? ""}
                      onChange={(e) => set(f.key, e.target.value)}
                      className={inputCls}
                    />
                  )}
                </div>
              ))}
            </div>

            {/* SMTP 分组附送测试邮件工具 */}
            {group === "邮件发送（SMTP）" && (
              <div className="mt-4 rounded-xl border border-dashed border-line bg-bg p-4">
                <h3 className="text-sm font-semibold text-ink">✉️ 发送测试邮件</h3>
                <p className="mt-1 text-xs text-muted">
                  请先「保存设置」再测试，测试使用已保存的配置。
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    value={testTo}
                    onChange={(e) => setTestTo(e.target.value)}
                    placeholder="收件邮箱，如 you@example.com"
                    aria-label="测试邮件收件邮箱"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    onClick={sendTest}
                    disabled={testing || !testTo.trim()}
                    className="shrink-0 rounded-lg border border-primary px-4 text-sm font-medium text-primary transition-colors hover:bg-primary-soft disabled:opacity-50"
                  >
                    {testing ? "发送中..." : "发送测试"}
                  </button>
                </div>
                {testMsg && (
                  <p className="mt-2 text-xs text-success">{testMsg}</p>
                )}
                {testErr && <p className="mt-2 text-xs text-red-600">{testErr}</p>}
              </div>
            )}
          </div>
        ))}
      </div>

      {msg && (
        <div className="mt-4 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
          {msg}
        </div>
      )}
      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </div>
      )}

      <div className="mt-5 flex justify-end">
        <button
          onClick={save}
          disabled={saving}
          className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
        >
          {saving ? "保存中..." : "保存设置"}
        </button>
      </div>

      {isDirty && (
        <div className="sticky bottom-4 z-30 mt-4 flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-surface/95 px-4 py-3 shadow-lg backdrop-blur">
          <span className="text-xs font-medium text-ink">
            有未保存的站点设置更改
          </span>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? "保存中..." : "立即保存设置"}
          </button>
        </div>
      )}
    </div>
  );
}
