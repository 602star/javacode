"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import RedeemForm from "@/components/RedeemForm";

export default function QuickRedeemModal({
  projectId,
  projectTitle,
  initialEmail = "",
  label = "🎟️ 已有兑换码，直接兑换",
  variant = "outline",
}: {
  projectId: string;
  projectTitle: string;
  initialEmail?: string;
  label?: string;
  variant?: "outline" | "solid";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [succeeded, setSucceeded] = useState(false);

  const handleClose = () => {
    setOpen(false);
    if (succeeded) {
      setSucceeded(false);
      router.refresh();
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        if (succeeded) {
          setSucceeded(false);
          router.refresh();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, succeeded, router]);

  const btnClass =
    variant === "solid"
      ? "mt-3 block w-full rounded-lg bg-primary px-4 py-2 text-center text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
      : "block w-full rounded-xl border border-primary/40 px-6 py-2.5 text-center text-sm font-semibold text-primary transition-colors hover:bg-primary-soft";

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSucceeded(false);
          setOpen(true);
        }}
        className={btnClass}
      >
        {label}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={handleClose}
          role="dialog"
          aria-modal="true"
          aria-label="快捷兑换"
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-surface p-6 text-ink shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-ink">
                  兑换「{projectTitle}」
                </h3>
                <p className="mt-0.5 text-xs text-muted">
                  输入兑换码即可原地解锁下载；支持单项目码、套餐码与全站通兑码。
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="关闭"
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg hover:text-ink"
              >
                ✕
              </button>
            </div>

            <RedeemForm
              initialEmail={initialEmail}
              defaultProjectId={projectId}
              onSuccess={() => {
                setSucceeded(true);
              }}
            />

            {succeeded && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={handleClose}
                  className="w-full rounded-xl bg-success px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                >
                  完成并刷新页面 / 查看已解锁内容
                </button>
              </div>
            )}

            <div className="mt-5 flex items-center justify-between border-t border-line pt-3 text-xs text-muted">
              <span>需要自助查单或找回历史访客凭证？</span>
              <Link
                href="/redeem"
                onClick={handleClose}
                className="font-medium text-primary hover:underline"
              >
                前往完整兑换页 →
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
