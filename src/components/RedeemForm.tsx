"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import CopyButton from "@/components/CopyButton";
import { formatFileSize } from "@/lib/delivery";

type RedeemDelivery = {
  configured: boolean;
  hosted: boolean;
  files?: Array<{ label: string; size?: number; downloadUrl: string | null }>;
  links?: Array<{
    label: string;
    code: string | null;
    note: string | null;
    downloadUrl: string | null;
  }>;
  code: string | null;
  note: string | null;
  downloadUrl: string | null;
  expiresAt: string | null;
  maxDownloads: number;
};

type RedeemResult = {
  ok: boolean;
  message: string;
  alreadyOwned?: boolean;
  duplicateWarning?: boolean;
  needsProjectSelect?: boolean;
  availableProjects?: Array<{
    id: string;
    title: string;
    price: string | null;
    summary: string;
  }>;
  isBundle?: boolean;
  bundleItems?: Array<{
    projectId: string;
    projectTitle: string;
    projectUrl: string;
    delivery: RedeemDelivery | null;
  }>;
  projectId?: string;
  projectTitle?: string;
  projectUrl?: string | null;
  downloadUrl?: string | null;
  delivery?: RedeemDelivery | null;
  mailStatus?: "sent" | "failed" | "skipped" | "none";
  boundToAccount?: boolean;
};

export default function RedeemForm({
  initialEmail = "",
  initialCode = "",
  defaultProjectId = "",
  onSuccess,
}: {
  initialEmail?: string;
  initialCode?: string;
  defaultProjectId?: string;
  onSuccess?: (result: RedeemResult) => void;
}) {
  const [code, setCode] = useState(initialCode);
  const [email, setEmail] = useState(initialEmail);
  const [selectedProjectId, setSelectedProjectId] = useState(defaultProjectId);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RedeemResult | null>(null);
  const formWrapperRef = useRef<HTMLDivElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const normalized = initialCode.trim();
    if (!normalized) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setCode(normalized);
      setSelectedProjectId(defaultProjectId);
      setResult(null);
      formWrapperRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      codeInputRef.current?.focus({ preventScroll: true });
    });
    return () => {
      cancelled = true;
    };
  }, [initialCode, defaultProjectId]);

  async function submitRedeem(
    confirmDuplicate = false,
    overrideProjectId?: string
  ) {
    if (!code.trim()) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          email,
          confirmDuplicate,
          selectedProjectId: overrideProjectId ?? (selectedProjectId || undefined),
        }),
      });
      const data = (await res.json()) as RedeemResult;
      setResult(data);
      if (data.ok) {
        onSuccess?.(data);
      }
    } catch {
      setResult({ ok: false, message: "网络错误，请稍后重试" });
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitRedeem(false);
  }

  const isOwnedWarning = Boolean(
    result?.ok &&
      result.alreadyOwned &&
      ((!result.isBundle && !result.delivery) ||
        (result.isBundle &&
          (result.bundleItems?.length ?? 0) > 0 &&
          result.bundleItems?.every((item) => !item.delivery)))
  );

  return (
    <div id="redeem-form" ref={formWrapperRef} className="mx-auto w-full max-w-md scroll-mt-24">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="code"
            className="mb-2 block text-sm font-medium text-ink"
          >
            兑换码
          </label>
          <input
            ref={codeInputRef}
            id="code"
            type="text"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setSelectedProjectId(defaultProjectId);
            }}
            placeholder="例如 CN-XXXX-XXXX-XXXX"
            className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div>
          <label
            htmlFor="email"
            className="mb-2 block text-sm font-medium text-ink"
          >
            邮箱 <span className="font-normal text-muted">（选填）</span>
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="用于接收交付信息副本"
            className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !code.trim()}
          className="w-full rounded-lg bg-primary py-3 font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-line-strong disabled:text-ink/80 disabled:hover:bg-line-strong"
        >
          {loading ? "兑换中..." : "立即兑换"}
        </button>
      </form>

      {/* 结果提示 */}
      {result && (
        <div
          className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
            isOwnedWarning
              ? "border-amber-300 bg-amber-50 text-amber-800"
              : result.ok
                ? "border-success/30 bg-success/10 text-success"
                : result.needsProjectSelect
                  ? "border-primary/30 bg-primary-soft/40 text-ink"
                  : result.duplicateWarning
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-red-300 bg-red-50 text-red-600"
          }`}
        >
          {result.message}

          {result.duplicateWarning && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Link
                href="/account"
                className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
              >
                去「我的兑换」直接下载
              </Link>
              <button
                type="button"
                disabled={loading}
                onClick={() => submitRedeem(true)}
                className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                {loading ? "核销中..." : "确认仍要消耗此新码"}
              </button>
            </div>
          )}

          {result.needsProjectSelect && result.availableProjects && (
            <div className="mt-3 space-y-2 rounded-lg bg-surface p-3 text-ink">
              {result.availableProjects.length === 0 ? (
                <div className="py-3 text-center text-xs text-muted">
                  暂无可兑换的已上架项目，请联系管理员
                </div>
              ) : (
                <>
                  <div className="max-h-60 space-y-1.5 overflow-y-auto">
                    {result.availableProjects.map((p) => (
                      <label
                        key={p.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                          selectedProjectId === p.id
                            ? "border-primary bg-primary-soft/30"
                            : "border-line hover:border-primary/50"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <input
                            type="radio"
                            name="any-project"
                            value={p.id}
                            checked={selectedProjectId === p.id}
                            onChange={() => setSelectedProjectId(p.id)}
                          />
                          <span className="truncate font-medium">{p.title}</span>
                        </div>
                        {p.price && (
                          <span className="shrink-0 font-semibold text-primary">
                            {p.price}
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={loading || !selectedProjectId}
                    onClick={() => submitRedeem(false, selectedProjectId)}
                    className="w-full rounded-lg bg-primary py-2 text-xs font-semibold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-line-strong disabled:text-ink/80 disabled:hover:bg-line-strong"
                  >
                    {loading ? "核销中..." : "确认兑换选中项目"}
                  </button>
                </>
              )}
            </div>
          )}

          {result.ok && result.isBundle && result.bundleItems && (
            <div className="mt-3 space-y-2.5">
              {result.bundleItems.map((item) => (
                <div
                  key={item.projectId}
                  className="rounded-lg border border-line bg-surface p-3 text-ink-soft"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      📦 {item.projectTitle}
                    </span>
                    <Link
                      href={item.projectUrl}
                      className="text-xs text-primary hover:underline"
                    >
                      项目页 →
                    </Link>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {!item.delivery ? (
                      <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800">
                        <div>该项目的下载凭证已过期或已被撤销，无法直接下载。</div>
                        <Link
                          href="/account"
                          className="mt-1 inline-block font-semibold text-amber-900 underline hover:opacity-80"
                        >
                          前往「我的兑换」申请续期 →
                        </Link>
                      </div>
                    ) : (
                      <>
                        {(item.delivery.files ?? []).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {(item.delivery.files ?? []).map((f, i) =>
                              f.downloadUrl ? (
                                <a
                                  key={`${f.label}-${i}`}
                                  href={f.downloadUrl}
                                  className="rounded-md bg-success px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90"
                                >
                                  ⬇ {f.label}
                                  {f.size ? ` (${formatFileSize(f.size)})` : ""}
                                </a>
                              ) : null
                            )}
                          </div>
                        )}
                        {(item.delivery.links ?? []).map((l, i) => (
                          <div
                            key={`${l.label}-${i}`}
                            className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-bg px-2 py-1.5 text-xs"
                          >
                            {l.downloadUrl && (
                              <a
                                href={l.downloadUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded bg-primary px-2 py-0.5 font-semibold text-white hover:bg-primary-hover"
                              >
                                🔗 {l.label}
                              </a>
                            )}
                            {l.code && (
                              <span className="inline-flex items-center gap-1">
                                <span>提取码：</span>
                                <span className="font-mono font-semibold text-ink">
                                  {l.code}
                                </span>
                                <CopyButton text={l.code} />
                              </span>
                            )}
                            {l.note && <span className="text-muted">{l.note}</span>}
                          </div>
                        ))}
                        {(item.delivery.expiresAt ||
                          (item.delivery.maxDownloads ?? 0) > 0) && (
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
                            {item.delivery.expiresAt && (
                              <span>有效期至 {item.delivery.expiresAt}</span>
                            )}
                            {(item.delivery.maxDownloads ?? 0) > 0 && (
                              <span>
                                每文件/渠道限下载 {item.delivery.maxDownloads} 次
                              </span>
                            )}
                          </div>
                        )}
                        {item.delivery.note && (
                          <div className="whitespace-pre-line text-xs text-muted">
                            {item.delivery.note}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}

              {result.mailStatus === "sent" && (
                <div className="text-xs">交付信息已发送至你的邮箱。</div>
              )}
              {result.mailStatus === "skipped" && (
                <div className="text-xs">
                  邮件服务未配置，交付信息仅在此页展示。
                </div>
              )}
              {result.mailStatus === "failed" && (
                <div className="text-xs">
                  邮件发送失败，请直接使用上方交付信息。
                </div>
              )}
              {result.boundToAccount ? (
                <div className="text-xs text-success">
                  已绑定到你的账号，可在
                  <Link href="/account" className="mx-0.5 underline">
                    我的兑换
                  </Link>
                  跨设备查看。
                </div>
              ) : (
                <div className="text-xs">
                  <Link href="/register" className="underline">
                    注册账号
                  </Link>
                  后兑换记录可跨设备找回，不怕清缓存。
                </div>
              )}
            </div>
          )}

          {result.ok && !result.isBundle && result.projectTitle && (
            <div className="mt-2 space-y-2">
              <div className="font-medium">
                {result.alreadyOwned ? "已找回：" : "已解锁："}
                {result.projectTitle}
              </div>

              {result.delivery?.configured ? (
                <div className="space-y-2 rounded-md bg-surface px-3 py-2.5 text-ink-soft">
                  {/* 多站内托管文件 */}
                  {(result.delivery.files ?? []).length > 0 && (
                    <div className="space-y-1.5">
                      {(result.delivery.files ?? []).map((f, i) =>
                        f.downloadUrl ? (
                          <a
                            key={`${f.label}-${i}`}
                            href={f.downloadUrl}
                            className="flex items-center justify-between gap-2 rounded-md bg-success px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:opacity-90"
                          >
                            <span className="truncate">⬇ 站内下载 · {f.label}</span>
                            {f.size ? (
                              <span className="shrink-0 font-normal text-white/85">
                                {formatFileSize(f.size)}
                              </span>
                            ) : null}
                          </a>
                        ) : null
                      )}
                    </div>
                  )}

                  {/* 多外链网盘渠道 */}
                  {(result.delivery.links ?? []).length > 0 && (
                    <div className="space-y-1.5">
                      {(result.delivery.links ?? []).map((l, i) => (
                        <div
                          key={`${l.label}-${i}`}
                          className="rounded-md border border-line bg-bg px-2.5 py-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {l.downloadUrl && (
                              <a
                                href={l.downloadUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded bg-primary px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-primary-hover"
                              >
                                🔗 {l.label}
                              </a>
                            )}
                            {l.code && (
                              <div className="flex items-center gap-1.5 text-xs">
                                <span>
                                  提取码：
                                  <span className="font-mono font-semibold text-ink">
                                    {l.code}
                                  </span>
                                </span>
                                <CopyButton text={l.code} />
                              </div>
                            )}
                          </div>
                          {l.note && (
                            <div className="mt-1 whitespace-pre-line text-xs">
                              {l.note}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 兼容无 files/links 的旧载荷 */}
                  {(result.delivery.files ?? []).length === 0 &&
                    (result.delivery.links ?? []).length === 0 &&
                    result.delivery.downloadUrl && (
                      <a
                        href={result.delivery.downloadUrl}
                        className="inline-block rounded-md bg-success px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:opacity-90"
                      >
                        ⬇ 下载交付内容
                        {result.delivery.hosted ? "" : " / 打开网盘地址"}
                      </a>
                    )}

                  {(result.delivery.expiresAt ||
                    result.delivery.maxDownloads > 0) && (
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      {result.delivery.expiresAt && (
                        <span>有效期至 {result.delivery.expiresAt}</span>
                      )}
                      {result.delivery.maxDownloads > 0 && (
                        <span>
                          每文件/渠道限下载 {result.delivery.maxDownloads} 次
                        </span>
                      )}
                    </div>
                  )}

                  {(result.delivery.links ?? []).length === 0 &&
                    result.delivery.code && (
                      <div className="flex items-center gap-2 text-xs">
                        <span>
                          提取码：
                          <span className="font-mono font-semibold text-ink">
                            {result.delivery.code}
                          </span>
                        </span>
                        <CopyButton text={result.delivery.code} />
                      </div>
                    )}
                  {result.delivery.note && (
                    <div className="whitespace-pre-line text-xs">
                      {result.delivery.note}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  <div>
                    {result.alreadyOwned
                      ? "该项目的下载凭证已过期或已被撤销，无法直接下载。"
                      : "该项目暂未配置在线交付内容，请留意管理员通知。"}
                  </div>
                  {result.alreadyOwned && (
                    <Link
                      href="/account"
                      className="inline-block rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      前往「我的兑换」申请续期 →
                    </Link>
                  )}
                </div>
              )}

              {result.mailStatus === "sent" && (
                <div className="text-xs">交付信息已发送至你的邮箱。</div>
              )}
              {result.mailStatus === "skipped" && (
                <div className="text-xs">
                  邮件服务未配置，交付信息仅在此页展示。
                </div>
              )}
              {result.mailStatus === "failed" && (
                <div className="text-xs">
                  邮件发送失败，请直接使用上方交付信息。
                </div>
              )}

              {result.boundToAccount && (
                <div className="text-xs text-success">
                  已绑定到你的账号，可在
                  <Link href="/account" className="mx-0.5 underline">
                    我的兑换
                  </Link>
                  跨设备查看。
                </div>
              )}
              {!result.boundToAccount && result.ok && !result.alreadyOwned && (
                <div className="text-xs">
                  <Link href="/register" className="underline">
                    注册账号
                  </Link>
                  后兑换记录可跨设备找回，不怕清缓存。
                </div>
              )}

              {result.projectUrl && (
                <Link
                  href={result.projectUrl}
                  className={`inline-block rounded-md border px-3 py-1.5 text-xs font-semibold ${
                    isOwnedWarning
                      ? "border-amber-400 text-amber-800 hover:bg-amber-100"
                      : "border-success/40 text-success hover:bg-success/10"
                  }`}
                >
                  查看项目页 →
                </Link>
              )}
            </div>
          )}
        </div>
      )}

      {/* 提示 */}
      <p className="mt-6 text-center text-xs text-muted">
        兑换码由第三方平台购买获得。兑换成功后即可下载交付内容；
        填写邮箱可同时收到一份副本。
      </p>
    </div>
  );
}
