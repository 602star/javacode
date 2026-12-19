"use client";

import { useEffect, useState } from "react";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import { EMAIL_THEME_META, type EmailTheme, type TemplateCategory } from "@/lib/email-themes";

export type EmailPreviewPayload = {
  subject: string;
  body: string;
  theme?: EmailTheme;
  category?: TemplateCategory;
  projectTitle?: string;
  nickname?: string;
  email?: string;
  includeUnsubscribe?: boolean;
  /** 若已知现成 HTML（如发件箱单条预览），直接展示无需再调 preview 接口 */
  preloadedHtml?: string;
  /** 是否允许在预览弹窗里直接发测试邮件 */
  allowTestSend?: boolean;
};

const TEST_EMAIL_STORAGE_KEY = "admin_last_test_email";

export default function EmailPreviewModal({
  payload,
  onClose,
}: {
  payload: EmailPreviewPayload | null;
  onClose: () => void;
}) {
  const { toast } = useAdminFeedback();
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [activeTheme, setActiveTheme] = useState<EmailTheme>("brand");
  const [html, setHtml] = useState("");
  const [renderedSubject, setRenderedSubject] = useState("");
  const [renderedText, setRenderedText] = useState("");
  const [loading, setLoading] = useState(false);

  const [testTo, setTestTo] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(TEST_EMAIL_STORAGE_KEY) || "";
  });
  const [sendingTest, setSendingTest] = useState(false);
  const [sendingBark, setSendingBark] = useState(false);

  // 打开新 payload 时同步初始皮肤
  const initialTheme: EmailTheme = payload?.theme ?? "brand";
  const [lastPayloadRef, setLastPayloadRef] = useState<EmailPreviewPayload | null>(null);
  if (payload !== lastPayloadRef) {
    setLastPayloadRef(payload);
    setActiveTheme(initialTheme);
  }

  useEffect(() => {
    if (!payload) return;
    if (payload.preloadedHtml) return;
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/admin/emails/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subject: payload.subject,
            body: payload.body,
            theme: activeTheme,
            projectTitle: payload.projectTitle,
            nickname: payload.nickname,
            email: payload.email,
            includeUnsubscribe: payload.includeUnsubscribe,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok) {
          setHtml(data.html || "");
          setRenderedSubject(data.subject || payload.subject);
          setRenderedText(data.text || payload.body);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [payload, activeTheme]);

  if (!payload) return null;

  const displayHtml = payload.preloadedHtml || html;
  const displaySubject = payload.preloadedHtml ? payload.subject : renderedSubject || payload.subject;
  const isAlert = payload.category === "alert";

  async function handleTestSend(e: React.FormEvent) {
    e.preventDefault();
    if (!payload) return;
    const to = testTo.trim();
    if (!to) {
      toast("请输入测试收件邮箱", "error");
      return;
    }
    setSendingTest(true);
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(TEST_EMAIL_STORAGE_KEY, to);
      }
      const res = await fetch("/api/admin/emails/test-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "email",
          to,
          subject: payload.subject,
          body: payload.body,
          theme: activeTheme,
          projectTitle: payload.projectTitle,
          nickname: payload.nickname,
          includeUnsubscribe: payload.includeUnsubscribe,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(data.message || `测试邮件已发送至 ${to}`);
      } else {
        toast(data.error || "测试发送失败", "error");
      }
    } catch {
      toast("网络错误，测试发送失败", "error");
    } finally {
      setSendingTest(false);
    }
  }

  async function handleBarkTest() {
    if (!payload) return;
    setSendingBark(true);
    try {
      const res = await fetch("/api/admin/emails/test-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "bark",
          subject: payload.subject,
          body: payload.body,
          theme: activeTheme,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(data.message || "Bark 测试推送已发送");
      } else {
        toast(data.error || "Bark 测试推送失败", "error");
      }
    } catch {
      toast("网络错误，Bark 推送失败", "error");
    } finally {
      setSendingBark(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-semibold text-ink">
              {isAlert ? "告警推送 & HTML 邮件双预览" : "邮件 HTML 渲染预览"}
            </h3>
            <p className="truncate text-xs text-muted">主题：{displaySubject}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!payload.preloadedHtml && (
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-bg p-0.5 text-[11px]">
                {EMAIL_THEME_META.map((th) => (
                  <button
                    key={th.key}
                    type="button"
                    onClick={() => setActiveTheme(th.key)}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 ${
                      activeTheme === th.key
                        ? "bg-surface font-medium text-ink shadow-xs"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: th.swatch }}
                    />
                    {th.label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex rounded-lg border border-line bg-bg p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewport("desktop")}
                className={`rounded-md px-2.5 py-1 ${
                  viewport === "desktop"
                    ? "bg-surface font-medium text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                桌面
              </button>
              <button
                type="button"
                onClick={() => setViewport("mobile")}
                className={`rounded-md px-2.5 py-1 ${
                  viewport === "mobile"
                    ? "bg-surface font-medium text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                手机
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted hover:text-ink"
            >
              关闭
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-auto bg-bg p-4">
          {/* 告警模板额外展示 iOS Bark 手机通知模拟卡片 */}
          {isAlert && !payload.preloadedHtml && (
            <div className="mx-auto max-w-md rounded-2xl border border-line bg-surface/95 p-3.5 shadow-sm">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-red-600 text-[10px] text-white">
                    B
                  </span>
                  Bark 推送预览
                </span>
                <span>刚刚</span>
              </div>
              <div className="mt-1.5 text-xs font-semibold text-ink">{displaySubject}</div>
              <div className="mt-1 whitespace-pre-wrap text-xs text-ink-soft">
                {(renderedText || payload.body).slice(0, 220)}
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex h-64 items-center justify-center text-sm text-muted">
              正在渲染预览...
            </div>
          ) : (
            <div
              className={`mx-auto overflow-hidden rounded-xl border border-line bg-white transition-all ${
                viewport === "mobile" ? "w-[375px]" : "w-full"
              }`}
            >
              <iframe
                title="邮件预览"
                srcDoc={displayHtml}
                sandbox=""
                className="h-[50vh] w-full border-0"
              />
            </div>
          )}
        </div>

        {payload.allowTestSend !== false && (
          <form
            onSubmit={handleTestSend}
            className="flex flex-wrap items-center gap-2 border-t border-line bg-surface px-5 py-3"
          >
            <span className="text-xs font-medium text-ink-soft">测试发送：</span>
            <input
              type="email"
              required
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              placeholder="输入你的接收邮箱，例如 admin@example.com"
              className="min-w-[220px] flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
            />
            <button
              type="submit"
              disabled={sendingTest}
              className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-50"
            >
              {sendingTest ? "发送中..." : "发测试邮件"}
            </button>
            {isAlert && (
              <button
                type="button"
                disabled={sendingBark}
                onClick={() => void handleBarkTest()}
                className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                {sendingBark ? "推送中..." : "🔔 发 Bark 测试推送"}
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
