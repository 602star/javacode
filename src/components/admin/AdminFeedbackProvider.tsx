"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ToastTone = "success" | "error" | "info";
type ToastItem = { id: number; text: string; tone: ToastTone };

type ConfirmOptions = {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
};

type AdminFeedbackContextValue = {
  toast: (text: string, tone?: ToastTone) => void;
  confirmDialog: (opts: ConfirmOptions) => Promise<boolean>;
};

const AdminFeedbackContext = createContext<AdminFeedbackContextValue | null>(
  null
);

export function AdminFeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const [confirmState, setConfirmState] = useState<
    (ConfirmOptions & { resolve: (v: boolean) => void }) | null
  >(null);

  const toast = useCallback((text: string, tone: ToastTone = "success") => {
    const id = nextId.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const confirmDialog = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ ...opts, resolve });
    });
  }, []);

  const closeConfirm = useCallback(
    (result: boolean) => {
      if (!confirmState) return;
      const { resolve } = confirmState;
      setConfirmState(null);
      resolve(result);
    },
    [confirmState]
  );

  useEffect(() => {
    if (!confirmState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeConfirm(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmState, closeConfirm]);

  return (
    <AdminFeedbackContext.Provider value={{ toast, confirmDialog }}>
      {children}

      {/* 右上角 Toast 队列 */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed right-4 top-4 z-[60] flex max-w-sm flex-col gap-2"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm shadow-lg backdrop-blur ${
                t.tone === "error"
                  ? "border-red-300 bg-red-50/95 text-red-700"
                  : t.tone === "info"
                    ? "border-primary/30 bg-surface/95 text-ink"
                    : "border-success/30 bg-surface/95 text-success"
              }`}
            >
              <span>{t.text}</span>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((x) => x.id !== t.id))
                }
                className="text-xs opacity-60 hover:opacity-100"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 全局确认弹窗 */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4"
          onClick={() => closeConfirm(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-ink">
              {confirmState.title || "请确认操作"}
            </h3>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-soft">
              {confirmState.message}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => closeConfirm(false)}
                className="rounded-lg border border-line px-4 py-2 text-xs font-medium text-ink-soft hover:text-ink"
              >
                {confirmState.cancelText || "取消"}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => closeConfirm(true)}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                  confirmState.danger
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-primary hover:bg-primary/90"
                }`}
              >
                {confirmState.confirmText || "确认"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminFeedbackContext.Provider>
  );
}

export function useAdminFeedback(): AdminFeedbackContextValue {
  const ctx = useContext(AdminFeedbackContext);
  if (!ctx) {
    // 兜底：若在 Provider 外调用仍可安全工作
    return {
      toast: (text) => {
        if (typeof window !== "undefined") window.alert(text);
      },
      confirmDialog: async (opts) =>
        typeof window !== "undefined" ? window.confirm(opts.message) : false,
    };
  }
  return ctx;
}
