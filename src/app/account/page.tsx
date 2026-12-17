import type { Metadata } from "next";
import Link from "next/link";
import { getUserSession } from "@/lib/user-auth";
import {
  listGrantsByUser,
  checkGrantState,
  listItemDownloadCounts,
} from "@/lib/grants";
import { listFavoriteProjects } from "@/lib/favorites";
import { getSettings } from "@/lib/settings";
import {
  formatFileSize,
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
} from "@/lib/delivery";
import LogoutButton from "@/components/LogoutButton";
import AccountSettings from "@/components/AccountSettings";
import CopyButton from "@/components/CopyButton";
import RenewalRequestButton from "@/components/RenewalRequestButton";
import IssueReportButton from "@/components/IssueReportButton";
import FavoriteButton from "@/components/FavoriteButton";
import { getDb } from "@/lib/db";

export async function generateMetadata(): Promise<Metadata> {
  const s = getSettings();
  return {
    title: `我的兑换 - ${s.site_name}`,
    description: "查看已兑换的项目与下载凭证。",
  };
}

export const dynamic = "force-dynamic";

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ renew?: string }>;
}) {
  const user = await getUserSession();
  const sp = await searchParams;
  const renewToken = (sp?.renew ?? "").trim();

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        {renewToken && (
          <div className="mb-6 rounded-2xl border border-primary/30 bg-surface p-6 shadow-sm">
            <h2 className="font-display text-lg font-semibold text-ink">
              提交下载凭证续期 / 重置次数申请
            </h2>
            <p className="mt-1 text-xs text-muted">
              无需登录，已自动识别你的凭证链接，提交后将推送通知给管理员处理。
            </p>
            <div className="mt-3">
              <RenewalRequestButton token={renewToken} defaultOpen />
            </div>
          </div>
        )}
        <div className="rounded-2xl border border-line bg-surface p-8 text-center shadow-sm">
          <div className="text-4xl">🔑</div>
          <h1 className="mt-4 font-display text-2xl font-semibold text-ink">
            请先登录
          </h1>
          <p className="mt-3 text-ink-soft">
            登录后可查看已兑换的项目。兑换记录绑定账号，换设备也不会丢。
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/login?next=%2Faccount"
              className="rounded-lg bg-primary px-6 py-3 font-semibold text-white transition-colors hover:bg-primary-hover"
            >
              登录
            </Link>
            <Link
              href="/register?next=%2Faccount"
              className="rounded-lg border border-line px-6 py-3 font-semibold text-ink transition-colors hover:border-primary hover:text-primary"
            >
              注册新账号
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const grants = listGrantsByUser(user.id);
  const favorites = listFavoriteProjects(user.id);
  const itemCountsMap = listItemDownloadCounts(grants.map((g) => g.id));
  const matchedRenewGrant = renewToken
    ? grants.find((g) => g.token === renewToken)
    : undefined;

  // 查询用户自己的续期申请记录（按 grant_id 归集最新状态）
  const renewalStatusMap = new Map<
    number,
    { status: string; admin_note: string | null; created_at: string }
  >();
  // 查询用户自己的售后工单记录（按 grant_id 归集，最多展示最近 3 条）
  type UserIssueItem = {
    id: number;
    grant_id: number;
    issue_type: string;
    description: string;
    status: string;
    admin_note: string | null;
    created_at: string;
    handled_at: string | null;
  };
  const issuesByGrant = new Map<number, UserIssueItem[]>();
  const ISSUE_TYPE_LABEL: Record<string, string> = {
    broken_link: "链接失效",
    extract_code: "提取码/文件异常",
    run_error: "运行报错",
    other: "其他问题",
  };
  if (grants.length > 0) {
    const gids = grants.map((g) => g.id);
    const placeholders = gids.map(() => "?").join(",");
    const rRows = getDb()
      .prepare(
        `SELECT grant_id, status, admin_note, created_at
           FROM grant_renewal_requests
          WHERE grant_id IN (${placeholders})
          ORDER BY id DESC`
      )
      .all(...gids) as Array<{
      grant_id: number;
      status: string;
      admin_note: string | null;
      created_at: string;
    }>;
    for (const r of rRows) {
      if (!renewalStatusMap.has(r.grant_id)) {
        renewalStatusMap.set(r.grant_id, {
          status: r.status,
          admin_note: r.admin_note,
          created_at: r.created_at,
        });
      }
    }

    const iRows = getDb()
      .prepare(
        `SELECT id, grant_id, issue_type, description, status, admin_note, created_at, handled_at
           FROM delivery_issue_reports
          WHERE grant_id IN (${placeholders})
          ORDER BY id DESC`
      )
      .all(...gids) as UserIssueItem[];
    for (const item of iRows) {
      const list = issuesByGrant.get(item.grant_id) ?? [];
      if (list.length < 3) {
        list.push(item);
        issuesByGrant.set(item.grant_id, list);
      }
    }
  }

  // 查询已购项目的最新更新日志（用于高亮「有新版」徽标）
  const latestChangelogMap = new Map<
    string,
    { version: string; created_at: string }
  >();
  if (grants.length > 0) {
    const pids = Array.from(new Set(grants.map((g) => g.project_id)));
    const placeholders = pids.map(() => "?").join(",");
    const rows = getDb()
      .prepare(
        `SELECT project_id, version, created_at
           FROM project_changelogs
          WHERE project_id IN (${placeholders})
          ORDER BY id DESC`
      )
      .all(...pids) as Array<{
      project_id: string;
      version: string;
      created_at: string;
    }>;
    for (const r of rows) {
      if (!latestChangelogMap.has(r.project_id)) {
        latestChangelogMap.set(r.project_id, {
          version: r.version,
          created_at: r.created_at,
        });
      }
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-3xl font-semibold text-ink">
            我的兑换
          </h1>
          <p className="mt-2 text-sm text-muted">
            {user.nickname ? `${user.nickname} · ` : ""}
            {user.email}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/redeem"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            兑换新项目
          </Link>
          <LogoutButton />
        </div>
      </div>

      <AccountSettings initialNickname={user.nickname} />

      {/* 已登录用户点击了未绑定账号的访客凭证续期链接时，仍提供直接续期表单 */}
      {renewToken && !matchedRenewGrant && (
        <div className="mt-6 rounded-2xl border border-primary/30 bg-surface p-5 shadow-sm">
          <h2 className="font-display text-base font-semibold text-ink">
            提交下载凭证续期 / 重置次数申请
          </h2>
          <p className="mt-1 text-xs text-muted">
            检测到你打开了一个未绑定当前账号的凭证续期链接，可直接提交申请给管理员处理。
          </p>
          <div className="mt-3">
            <RenewalRequestButton token={renewToken} defaultOpen />
          </div>
        </div>
      )}

      {grants.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-line-strong py-16 text-center">
          <div className="font-display text-4xl text-muted">📦</div>
          <p className="mt-3 text-ink-soft">还没有兑换记录</p>
          <p className="mt-2 text-xs text-muted">
            如果此前未登录时使用过兑换码，可点击上方「🔑 认领历史兑换码」将订单绑定到当前账号。
          </p>
          <Link
            href="/redeem"
            className="mt-4 inline-block rounded-lg border border-line px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-primary hover:text-primary"
          >
            去兑换
          </Link>
        </div>
      ) : (
        <div className="mt-8 space-y-4">
          {grants.map((g) => {
            const baseState = checkGrantState(g, { ignoreDownloadLimit: true });
            const latestLog = latestChangelogMap.get(g.project_id);
            const hasNewVersion = Boolean(
              latestLog && latestLog.created_at > g.created_at
            );
            const isPublished = g.project_status === "published";
            const files = normalizeDeliveryFiles(
              g.project_delivery_files,
              g.project_delivery_file
            );
            const links = normalizeDeliveryLinks(
              g.project_delivery_links,
              g.project_delivery_url,
              g.project_delivery_code
            );
            const hasChannels = files.length > 0 || links.length > 0;
            const itemCounts = itemCountsMap.get(g.id);
            const getItemUsed = (itemKey: string) => {
              if (itemCounts && itemCounts.has(itemKey)) {
                return itemCounts.get(itemKey) ?? 0;
              }
              return files.length + links.length <= 1 ? g.download_count : 0;
            };
            const allChannelsExhausted =
              baseState.ok &&
              g.max_downloads > 0 &&
              (hasChannels
                ? [
                    ...files.map((f) => getItemUsed(`file:${f.path}`)),
                    ...links.map((l) => getItemUsed(`link:${l.url}`)),
                  ].every((c) => c >= g.max_downloads)
                : g.download_count >= g.max_downloads);
            const anyChannelExhausted =
              baseState.ok &&
              g.max_downloads > 0 &&
              (hasChannels
                ? [
                    ...files.map((f) => getItemUsed(`file:${f.path}`)),
                    ...links.map((l) => getItemUsed(`link:${l.url}`)),
                  ].some((c) => c >= g.max_downloads)
                : g.download_count >= g.max_downloads);
            const state = allChannelsExhausted
              ? ({
                  ok: false,
                  reason: "exhausted",
                  message: `各下载渠道均已达到上限（每项 ${g.max_downloads} 次）`,
                } as const)
              : baseState;
            const latestRenewal = renewalStatusMap.get(g.id);
            const hasPendingRenewal = latestRenewal?.status === "pending";
            const grantIssues = issuesByGrant.get(g.id) ?? [];
            const hasDeliveryDetail = Boolean(
              state.ok &&
                g.project_status &&
                (hasChannels || g.project_delivery_code || g.project_delivery_note)
            );
            return (
              <div
                key={g.id}
                className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-start"
              >
                {/* 封面 */}
                <div className="h-20 w-32 shrink-0 overflow-hidden rounded-xl bg-bg">
                  {g.project_cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={g.project_cover}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-2xl text-muted">
                      📁
                    </div>
                  )}
                </div>

                {/* 信息 */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {isPublished ? (
                      <Link
                        href={`/project/${g.project_id}`}
                        className="truncate font-semibold text-ink hover:text-primary"
                      >
                        {g.project_title ?? g.project_id}
                      </Link>
                    ) : (
                      <span className="truncate font-semibold text-ink">
                        {g.project_title ?? g.project_id}
                      </span>
                    )}
                    {state.ok ? (
                      <span className="shrink-0 rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                        有效
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                        已失效
                      </span>
                    )}
                    {g.project_status === "draft" && (
                      <span className="shrink-0 rounded-md bg-line px-2 py-0.5 text-xs font-medium text-muted">
                        已下架（仍可下载）
                      </span>
                    )}
                    {!g.project_status && (
                      <span className="shrink-0 rounded-md bg-line px-2 py-0.5 text-xs font-medium text-muted">
                        项目已删除
                      </span>
                    )}
                    {hasNewVersion && latestLog && (
                      isPublished ? (
                        <Link
                          href={`/project/${g.project_id}#changelog`}
                          className="shrink-0 rounded-md bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary hover:bg-primary hover:text-white"
                        >
                          🆕 有新版 {latestLog.version}
                        </Link>
                      ) : (
                        <span className="shrink-0 rounded-md bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
                          🆕 有新版 {latestLog.version}
                        </span>
                      )
                    )}
                    {latestRenewal && (
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${
                          latestRenewal.status === "pending"
                            ? "bg-amber-100 text-amber-800"
                            : latestRenewal.status === "approved"
                              ? "bg-success/10 text-success"
                              : "bg-red-100 text-red-700"
                        }`}
                        title={latestRenewal.admin_note || undefined}
                      >
                        {latestRenewal.status === "pending"
                          ? "⏳ 续期审批中"
                          : latestRenewal.status === "approved"
                            ? "✅ 续期已通过"
                            : `❌ 续期已驳回${latestRenewal.admin_note ? `：${latestRenewal.admin_note}` : ""}`}
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                    <span>兑换于 {g.created_at}</span>
                    {g.code && <span>兑换码 {g.code}</span>}
                    {g.expires_at && <span>有效期至 {g.expires_at}</span>}
                    {g.max_downloads > 0 && (
                      <span>
                        {files.length + links.length > 1
                          ? `每项限 ${g.max_downloads} 次（累计已下 ${g.download_count} 次）`
                          : `下载 ${g.download_count}/${g.max_downloads}`}
                      </span>
                    )}
                  </div>

                  {hasDeliveryDetail && (
                    <div className="mt-3 space-y-2 rounded-xl bg-bg p-3 text-xs text-ink-soft">
                      {/* 站内托管文件按钮 */}
                      {files.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {files.map((f, i) => {
                            const used = getItemUsed(`file:${f.path}`);
                            const exhausted =
                              g.max_downloads > 0 && used >= g.max_downloads;
                            const remaining =
                              g.max_downloads > 0
                                ? Math.max(0, g.max_downloads - used)
                                : null;
                            if (exhausted) {
                              return (
                                <span
                                  key={`${f.path}-${i}`}
                                  aria-disabled="true"
                                  className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-medium text-amber-800"
                                >
                                  <span>
                                    🚫 {f.label}（已达上限 {used}/{g.max_downloads}）
                                  </span>
                                  {f.size ? (
                                    <span className="font-normal text-amber-700/80">
                                      ({formatFileSize(f.size)})
                                    </span>
                                  ) : null}
                                </span>
                              );
                            }
                            return (
                              <a
                                key={`${f.path}-${i}`}
                                href={`/api/download/${g.token}?channel=file&index=${i}`}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-success px-3 py-1.5 font-semibold text-white transition-colors hover:opacity-90"
                              >
                                <span>⬇ {f.label}</span>
                                {f.size ? (
                                  <span className="font-normal text-white/80">
                                    ({formatFileSize(f.size)})
                                  </span>
                                ) : null}
                                {remaining !== null && (
                                  <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-normal">
                                    余 {remaining}/{g.max_downloads}
                                  </span>
                                )}
                              </a>
                            );
                          })}
                        </div>
                      )}

                      {/* 外链渠道按钮与各自提取码 */}
                      {links.length > 0 && (
                        <div className="space-y-1.5">
                          {links.map((l, i) => {
                            const used = getItemUsed(`link:${l.url}`);
                            const exhausted =
                              g.max_downloads > 0 && used >= g.max_downloads;
                            const remaining =
                              g.max_downloads > 0
                                ? Math.max(0, g.max_downloads - used)
                                : null;
                            return (
                              <div
                                key={`${l.url}-${i}`}
                                className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5"
                              >
                                {exhausted ? (
                                  <span
                                    aria-disabled="true"
                                    className="cursor-not-allowed rounded border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800"
                                  >
                                    🚫 {l.label}（已达上限 {used}/{g.max_downloads}）
                                  </span>
                                ) : (
                                  <>
                                    <a
                                      href={`/api/download/${g.token}?channel=link&index=${i}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="rounded bg-primary px-2.5 py-1 font-semibold text-white transition-colors hover:bg-primary-hover"
                                    >
                                      🔗 {l.label}
                                    </a>
                                    {remaining !== null && (
                                      <span className="text-[11px] text-muted">
                                        余 {remaining}/{g.max_downloads} 次
                                      </span>
                                    )}
                                  </>
                                )}
                                {l.code && (
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="text-muted">提取码：</span>
                                    <span className="font-mono font-semibold text-ink">
                                      {l.code}
                                    </span>
                                    <CopyButton text={l.code} />
                                  </span>
                                )}
                                {l.note && (
                                  <span className="text-muted">{l.note}</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {links.length === 0 && g.project_delivery_code && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-muted">提取码：</span>
                          <span className="font-mono font-semibold text-ink">
                            {g.project_delivery_code}
                          </span>
                          <CopyButton text={g.project_delivery_code} />
                        </div>
                      )}
                      {g.project_delivery_note && (
                        <p className="whitespace-pre-line leading-relaxed">
                          {g.project_delivery_note}
                        </p>
                      )}
                    </div>
                  )}

                  {!state.ok && (
                    <div className="mt-2 space-y-2">
                      <p className="text-xs text-amber-700">{state.message}</p>
                      {state.reason !== "revoked" && !hasPendingRenewal && (
                        <RenewalRequestButton
                          grantId={g.id}
                          defaultOpen={renewToken === g.token}
                        />
                      )}
                    </div>
                  )}
                  {state.ok &&
                    (renewToken === g.token || anyChannelExhausted) &&
                    !hasPendingRenewal && (
                      <div className="mt-2">
                        {anyChannelExhausted && (
                          <p className="mb-1 text-xs text-amber-700">
                            部分文件/渠道下载次数已用完，可提交申请重置次数。
                          </p>
                        )}
                        <RenewalRequestButton
                          grantId={g.id}
                          defaultOpen={renewToken === g.token}
                        />
                      </div>
                    )}

                  {grantIssues.length > 0 && (
                    <div className="mt-3 space-y-2 rounded-xl border border-line bg-bg/70 p-3 text-xs">
                      <div className="font-medium text-ink">
                        🛠️ 售后反馈记录（最近 {grantIssues.length} 条）
                      </div>
                      {grantIssues.map((iss) => {
                        const statusMeta =
                          iss.status === "resolved"
                            ? {
                                label: "已解决",
                                cls: "bg-success/10 text-success",
                              }
                            : iss.status === "closed"
                              ? {
                                  label: "已关闭",
                                  cls: "bg-line text-muted",
                                }
                              : {
                                  label: "处理中",
                                  cls: "bg-amber-100 text-amber-800",
                                };
                        return (
                          <div
                            key={iss.id}
                            className="rounded-lg border border-line bg-surface p-2.5"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-bg px-1.5 py-0.5 text-[11px] font-medium text-ink">
                                {ISSUE_TYPE_LABEL[iss.issue_type] ?? "售后反馈"}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${statusMeta.cls}`}
                              >
                                {statusMeta.label}
                              </span>
                              <span className="text-[11px] text-muted">
                                #{iss.id} · {iss.created_at}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-line text-ink-soft">
                              {iss.description}
                            </p>
                            {iss.admin_note && (
                              <div className="mt-2 rounded-md border-l-2 border-primary bg-primary-soft/30 px-2.5 py-1.5 text-ink">
                                <span className="font-semibold text-primary">
                                  官方回复：
                                </span>
                                <span className="whitespace-pre-line">
                                  {iss.admin_note}
                                </span>
                                {iss.handled_at && (
                                  <span className="ml-2 text-[11px] text-muted">
                                    ({iss.handled_at})
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 操作 */}
                <div className="flex shrink-0 flex-wrap gap-2">
                  {(!state.ok || !g.project_status) && (
                    <span className="rounded-lg bg-line px-4 py-2 text-sm text-muted">
                      不可下载
                    </span>
                  )}
                  {state.ok && g.project_status && !hasChannels && (
                    <span className="rounded-lg bg-bg px-3 py-2 text-xs font-medium text-muted">
                      {g.project_delivery_note || g.project_delivery_code
                        ? "查看下方交付说明"
                        : "交付物待补充"}
                    </span>
                  )}
                  {isPublished && (
                    <Link
                      href={`/project/${g.project_id}`}
                      className="rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-primary hover:text-primary"
                    >
                      项目页
                    </Link>
                  )}
                  {!g.revoked && <IssueReportButton grantId={g.id} />}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 我的收藏 */}
      <div className="mt-12">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-ink">
            我的收藏
          </h2>
          <span className="text-xs text-muted">共 {favorites.length} 个项目</span>
        </div>

        {favorites.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-line-strong py-10 text-center">
            <p className="text-sm text-ink-soft">还没有收藏项目</p>
            <Link
              href="/#projects"
              className="mt-3 inline-block text-xs font-medium text-primary hover:underline"
            >
              去逛逛精选项目 →
            </Link>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {favorites.map((f) => (
              <Link
                key={f.project_id}
                href={`/project/${f.project_id}`}
                className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
              >
                <div className="relative aspect-[16/10] bg-bg">
                  {f.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={f.cover}
                      alt={f.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-3xl text-muted">
                      📁
                    </div>
                  )}
                  {f.price && (
                    <span className="absolute right-2.5 top-2.5 rounded-md bg-white/90 px-2 py-0.5 text-xs font-bold text-primary shadow-sm">
                      {f.price}
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <div className="truncate font-semibold text-ink group-hover:text-primary">
                    {f.title}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-ink-soft">
                    {f.summary}
                  </p>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-[11px] text-muted">
                    <span>收藏于 {f.created_at.slice(0, 10)}</span>
                    <FavoriteButton
                      projectId={f.project_id}
                      initialFavorited
                      loggedIn
                      compact
                    />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
