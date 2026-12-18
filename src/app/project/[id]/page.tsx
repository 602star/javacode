import { isVideoUrl } from "@/lib/video";
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import {
  getProjectById,
  getProjectByIdAnyStatus,
  getRelatedProjects,
  incrementViews,
  getProjectForDelivery,
  getDeliveryPreviewSummary,
} from "@/lib/projects";
import { requireAdmin } from "@/lib/auth";
import { formatFileSize, type DeliveryFileItem, type DeliveryLinkItem } from "@/lib/delivery";
import { grantCookieName } from "@/lib/crypto";
import {
  checkGrantState,
  findUserGrantForProject,
  listItemDownloadCounts,
  resolveGrant,
  type GrantRow,
} from "@/lib/grants";
import { getUserSession } from "@/lib/user-auth";
import { isProjectFavorited } from "@/lib/favorites";
import { getCategoryLabels } from "@/lib/categories";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";
import { getDb } from "@/lib/db";
import ProjectCover from "@/components/ProjectCover";
import ProjectCard from "@/components/ProjectCard";
import ProjectDetailSections from "@/components/ProjectDetailSections";
import ProjectGallery from "@/components/ProjectGallery";
import BilibiliPlayerModal from "@/components/BilibiliPlayerModal";
import FavoriteButton from "@/components/FavoriteButton";
import PurchaseGuideModal from "@/components/PurchaseGuideModal";
import QuickRedeemModal from "@/components/QuickRedeemModal";
import ShareLinkButton from "@/components/ShareLinkButton";
import CopyButton from "@/components/CopyButton";
import RenewalRequestButton from "@/components/RenewalRequestButton";
import IssueReportButton from "@/components/IssueReportButton";
import ProjectReviews, { type ReviewItem } from "@/components/ProjectReviews";
import { resolveProjectPrice } from "@/lib/promo";
import JsonLd from "@/components/JsonLd";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const siteName = getSettings().site_name;
  const project = getProjectById(id);
  if (project) {
    return {
      title: `${project.title} - ${siteName}`,
      description: project.summary,
    };
  }
  const admin = await requireAdmin();
  if (admin) {
    const draft = getProjectByIdAnyStatus(id);
    if (draft) {
      return {
        title: `[草稿预览] ${draft.title} - ${siteName}`,
        description: draft.summary,
      };
    }
  }
  notFound();
}

// 交付区块：已解锁显示多渠道限时下载入口（站内托管 + 多外链网盘），未解锁提示兑换 / 登录找回
function DeliveryBlock({
  projectId,
  projectTitle,
  userEmail,
  delivery,
  preview,
  unlocked,
  grant,
  itemCounts,
  notice,
  loggedIn,
  canReportIssue,
}: {
  projectId: string;
  projectTitle: string;
  userEmail: string;
  /** 交付相关字段。类型上强制要求调用方显式传入，
   *  避免把不含交付信息的公开投影误当作已解锁数据。 */
  delivery: {
    url?: string;
    code?: string;
    note?: string;
    file?: string;
    files?: DeliveryFileItem[];
    links?: DeliveryLinkItem[];
  };
  preview?: {
    files: Array<{ label: string; size?: number }>;
    linkLabels: string[];
  };
  unlocked: boolean;
  grant: GrantRow | null;
  itemCounts?: Map<string, number>;
  notice: string | null;
  loggedIn: boolean;
  canReportIssue: boolean;
}) {
  const files = delivery.files ?? [];
  const links = delivery.links ?? [];
  const configured = Boolean(
    files.length > 0 ||
      links.length > 0 ||
      delivery.url ||
      delivery.code ||
      delivery.note ||
      delivery.file
  );

  if (!unlocked) {
    const pFiles = preview?.files ?? [];
    const pLinks = preview?.linkLabels ?? [];
    return (
      <div className="rounded-xl border border-dashed border-line bg-bg p-4">
        <div className="flex items-center gap-2 text-sm font-medium text-ink">
          <span>🔒</span> 交付内容未解锁
        </div>
        {notice ? (
          <div className="mt-1 space-y-2">
            <p className="text-xs text-amber-700">{notice}</p>
            {grant && !grant.revoked && (
              <RenewalRequestButton
                grantId={loggedIn && grant.user_id !== null ? grant.id : undefined}
                token={!loggedIn || grant.user_id === null ? grant.token : undefined}
              />
            )}
          </div>
        ) : (
          <p className="mt-1 text-xs text-ink-soft">
            使用兑换码兑换后，即可在此查看下载地址与提取码。
          </p>
        )}

        {(pFiles.length > 0 || pLinks.length > 0) && (
          <div className="mt-3 rounded-lg border border-line bg-surface p-2.5 text-xs">
            <div className="font-medium text-ink">📦 解锁后可获取：</div>
            <ul className="mt-1.5 space-y-1 text-ink-soft">
              {pFiles.map((f, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  <span className="truncate">• {f.label}</span>
                  {f.size ? (
                    <span className="shrink-0 text-[11px] text-muted">
                      {formatFileSize(f.size)}
                    </span>
                  ) : null}
                </li>
              ))}
              {pLinks.length > 0 && (
                <li className="text-muted">
                  • 网盘线路：{pLinks.join(" / ")}（共 {pLinks.length} 条）
                </li>
              )}
            </ul>
          </div>
        )}

        <QuickRedeemModal
          projectId={projectId}
          projectTitle={projectTitle}
          initialEmail={userEmail}
          label="立即兑换解锁"
          variant="solid"
        />
        {!loggedIn && (
          <p className="mt-2 text-center text-xs text-muted">
            已兑换过？
            <Link
              href={`/login?next=${encodeURIComponent(`/project/${projectId}`)}`}
              className="text-primary hover:underline"
            >
              登录
            </Link>
            后可在「我的兑换」跨设备找回
          </p>
        )}
      </div>
    );
  }

  if (!configured) {
    return (
      <div className="rounded-xl border border-dashed border-line bg-bg p-4 text-sm text-ink-soft">
        <div className="flex items-center gap-2 font-medium text-ink">
          <span>📦</span> 交付内容待补充
        </div>
        <p className="mt-1 text-xs">
          管理员尚未为该项目配置下载内容，请联系管理员获取。
        </p>
      </div>
    );
  }

  const maxDownloads = grant?.max_downloads ?? 0;
  const hasChannels = files.length > 0 || links.length > 0;
  const getItemUsed = (itemKey: string) => {
    if (itemCounts && itemCounts.has(itemKey)) {
      return itemCounts.get(itemKey) ?? 0;
    }
    return files.length + links.length <= 1 ? (grant?.download_count ?? 0) : 0;
  };
  const anyChannelExhausted = Boolean(
    grant &&
      maxDownloads > 0 &&
      (hasChannels
        ? [
            ...files.map((f) => getItemUsed(`file:${f.path}`)),
            ...links.map((l) => getItemUsed(`link:${l.url}`)),
          ].some((c) => c >= maxDownloads)
        : grant.download_count >= maxDownloads)
  );

  return (
    <div className="rounded-xl border border-success/30 bg-success/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-success">
          <span>✅</span> 交付内容已解锁
        </div>
        {canReportIssue && grant && (
          <IssueReportButton grantId={grant.id} showAccountLink />
        )}
      </div>

      {/* 站内托管文件（支持多个） */}
      {grant && files.length > 0 && (
        <div className="mt-3 space-y-2">
          {files.map((f, i) => {
            const used = getItemUsed(`file:${f.path}`);
            const exhausted = maxDownloads > 0 && used >= maxDownloads;
            const remaining =
              maxDownloads > 0 ? Math.max(0, maxDownloads - used) : null;
            if (exhausted) {
              return (
                <div
                  key={`${f.path}-${i}`}
                  aria-disabled="true"
                  className="flex cursor-not-allowed items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-800"
                >
                  <span className="truncate">
                    🚫 站内下载 · {f.label}（次数已用完 {used}/{maxDownloads}）
                  </span>
                  {f.size ? (
                    <span className="shrink-0 text-xs font-normal text-amber-700/80">
                      {formatFileSize(f.size)}
                    </span>
                  ) : null}
                </div>
              );
            }
            return (
              <a
                key={`${f.path}-${i}`}
                href={`/api/download/${grant.token}?channel=file&index=${i}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-success px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:opacity-90"
              >
                <span className="truncate">⬇ 站内下载 · {f.label}</span>
                <span className="flex shrink-0 items-center gap-2 text-xs font-normal text-white/85">
                  {f.size ? <span>{formatFileSize(f.size)}</span> : null}
                  {remaining !== null && (
                    <span className="rounded bg-white/15 px-1.5 py-0.5 text-[11px]">
                      余 {remaining}/{maxDownloads} 次
                    </span>
                  )}
                </span>
              </a>
            );
          })}
        </div>
      )}

      {/* 外链网盘渠道（支持多个，各自独立提取码与说明） */}
      {grant && links.length > 0 && (
        <div className="mt-3 space-y-2">
          {links.map((l, i) => {
            const used = getItemUsed(`link:${l.url}`);
            const exhausted = maxDownloads > 0 && used >= maxDownloads;
            const remaining =
              maxDownloads > 0 ? Math.max(0, maxDownloads - used) : null;
            return (
              <div
                key={`${l.url}-${i}`}
                className="rounded-lg border border-line bg-surface p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {exhausted ? (
                      <span
                        aria-disabled="true"
                        className="inline-block cursor-not-allowed rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"
                      >
                        🚫 {l.label}（已达上限 {used}/{maxDownloads}）
                      </span>
                    ) : (
                      <a
                        href={`/api/download/${grant.token}?channel=link&index=${i}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-primary-hover"
                      >
                        🔗 {l.label}
                      </a>
                    )}
                    {!exhausted && remaining !== null && (
                      <span className="text-[11px] text-muted">
                        剩余 {remaining}/{maxDownloads} 次
                      </span>
                    )}
                  </div>
                  {l.code && (
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-muted">提取码</span>
                      <span className="font-mono font-semibold text-ink">
                        {l.code}
                      </span>
                      <CopyButton text={l.code} />
                    </div>
                  )}
                </div>
                {l.note && (
                  <p className="mt-2 whitespace-pre-line text-xs text-ink-soft">
                    {l.note}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 仅配置了旧版提取码而无链接时的兜底 */}
      {links.length === 0 && delivery.code && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 text-sm">
          <span className="text-muted">提取码</span>
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-ink">
              {delivery.code}
            </span>
            <CopyButton text={delivery.code} />
          </div>
        </div>
      )}

      {grant && (grant.expires_at || grant.max_downloads > 0) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
          {grant.expires_at && <span>链接有效期至 {grant.expires_at}</span>}
          {grant.max_downloads > 0 && (
            <span>
              单文件/渠道限下载 {grant.max_downloads} 次（累计已下载 {grant.download_count} 次）
            </span>
          )}
        </div>
      )}

      {anyChannelExhausted && grant && !grant.revoked && (
        <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs text-amber-800">
            部分或全部文件/渠道下载次数已用完，可提交申请重置次数。
          </p>
          <RenewalRequestButton
            grantId={loggedIn && grant.user_id !== null ? grant.id : undefined}
            token={!loggedIn || grant.user_id === null ? grant.token : undefined}
          />
        </div>
      )}

      {delivery.note && (
        <p className="mt-3 whitespace-pre-line text-xs leading-relaxed text-ink-soft">
          {delivery.note}
        </p>
      )}

      <p className="mt-3 text-xs text-muted">
        请勿转发下载链接。链接带有访问凭证，可被管理员撤销。
      </p>
    </div>
  );
}

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let project = getProjectById(id);
  let isDraftPreview = false;
  if (!project) {
    const admin = await requireAdmin();
    if (admin) {
      const anyProj = getProjectByIdAnyStatus(id);
      if (anyProj) {
        project = anyProj;
        isDraftPreview = anyProj.status !== "published";
      }
    }
  }
  if (!project) notFound();

  // 浏览量真实累加（服务端 +1），但要排除 Next 的预取请求与管理员草稿预览：
  // <Link> 进入视口时会发 prefetch（带 next-router-prefetch 头），
  // 那只是预热，不是真实访问；不排除会让列表页一屏把多个项目各 +1。
  const hdrs = await headers();
  const isPrefetch =
    hdrs.get("next-router-prefetch") === "1" ||
    hdrs.get("x-middleware-prefetch") === "1";
  if (!isPrefetch && !isDraftPreview) {
    incrementViews(project.id);
    project.views += 1;
  }

  // 解锁判定：账号凭证（跨设备）优先，其次本机 cookie 凭证
  const cookieStore = await cookies();
  const user = await getUserSession();

  let grant = resolveGrant(
    project.id,
    cookieStore.get(grantCookieName(project.id))?.value
  );
  if (grant && grant.user_id !== null && (!user || grant.user_id !== user.id)) {
    grant = null;
  }

  if (user) {
    const userGrant = findUserGrantForProject(user.id, project.id);
    if (userGrant) {
      const userState = checkGrantState(userGrant, { ignoreDownloadLimit: true });
      const localState = grant
        ? checkGrantState(grant, { ignoreDownloadLimit: true })
        : null;
      // 账号凭证有效就用账号的；否则退回本机凭证
      if (userState.ok || !localState?.ok) grant = userGrant;
    }
  }

  const state = grant ? checkGrantState(grant, { ignoreDownloadLimit: true }) : null;
  const unlocked = Boolean(grant && state?.ok);
  const itemCounts = grant
    ? listItemDownloadCounts([grant.id]).get(grant.id)
    : undefined;

  // 交付字段只在解锁后才读取，避免进入未授权页面的载荷；未解锁时仅读取脱敏文件名与体积预览
  const deliveryInfo = unlocked ? getProjectForDelivery(project.id) : undefined;
  const deliveryPreview = !unlocked
    ? getDeliveryPreviewSummary(project.id)
    : undefined;
  const notice =
    grant && state && !state.ok
      ? `${state.message}，可在线申请续期或联系管理员重新发放。`
      : null;

  const related = getRelatedProjects(project.id, project.tags, 3);
  const favorited = user ? isProjectFavorited(user.id, project.id) : false;

  const categoryLabels = getCategoryLabels();
  const settings = getSettings();
  const effectivePurchaseUrl =
    project.purchaseUrl || settings.default_purchase_url || undefined;
  const changelogs = getDb()
    .prepare(
      "SELECT id, version, content, created_at FROM project_changelogs WHERE project_id = ? ORDER BY id DESC LIMIT 10"
    )
    .all(project.id) as Array<{
    id: number;
    version: string;
    content: string;
    created_at: string;
  }>;
  const reviews = getDb()
    .prepare(
      `SELECT id, rating, content, author_name, created_at, admin_reply, admin_reply_at
         FROM project_reviews
        WHERE project_id = ? AND status = 'published'
        ORDER BY id DESC LIMIT 20`
    )
    .all(project.id) as ReviewItem[];
  const reviewStats = getDb()
    .prepare(
      `SELECT COUNT(*) AS total, AVG(rating) AS avg_rating
         FROM project_reviews
        WHERE project_id = ? AND status = 'published'`
    )
    .get(project.id) as { total: number; avg_rating: number | null };
  const myReview = user
    ? (getDb()
        .prepare(
          `SELECT rating, content, status
             FROM project_reviews
            WHERE project_id = ? AND user_id = ?`
        )
        .get(project.id, user.id) as
        | { rating: number; content: string; status: string }
        | undefined)
    : undefined;
  const canReview = Boolean(
    user && grant && grant.user_id === user.id && !grant.revoked
  );
  const priceInfo = resolveProjectPrice(project);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* 项目结构化数据（富媒体搜索结果） */}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Product",
          name: project.title,
          description: project.summary,
          ...(project.tags.length > 0
            ? { keywords: project.tags.join(",") }
            : {}),
          ...(project.gallery.length > 0 || project.cover
            ? {
                image: (project.gallery.length > 0
                  ? project.gallery
                  : [project.cover]
                )
                  .filter((img): img is string => Boolean(img) && !isVideoUrl(img as string))
                  .map((img) =>
                    /^https?:\/\//i.test(img)
                      ? img
                      : `${getSiteUrl()}${img.startsWith("/") ? img : `/${img}`}`
                  ),
              }
            : {}),
          ...(priceInfo.currentPrice
            ? {
                offers: {
                  "@type": "Offer",
                  price:
                    String(priceInfo.currentPrice).replace(/[^\d.]/g, "") ||
                    undefined,
                  priceCurrency: "CNY",
                  availability: "https://schema.org/InStock",
                },
              }
            : {}),
        }}
      />

      {project.detail?.faqs && project.detail.faqs.length > 0 && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: project.detail.faqs
              .filter((f) => f.q.trim() && f.a.trim())
              .map((f) => ({
                "@type": "Question",
                name: f.q.trim(),
                acceptedAnswer: {
                  "@type": "Answer",
                  text: f.a.trim(),
                },
              })),
          }}
        />
      )}

      {/* 管理员草稿/下架预览提示 */}
      {isDraftPreview && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>
            ⚠️ 当前为「草稿 / 已下架」预览模式，仅管理员可见，前台访客无法访问。
          </span>
          <Link
            href="/admin/projects"
            className="font-medium underline hover:text-amber-950"
          >
            返回项目管理 →
          </Link>
        </div>
      )}

      {/* 面包屑 */}
      <nav className="mb-4 text-sm text-muted">
        <Link href="/" className="hover:text-primary">
          首页
        </Link>
        <span className="mx-2">/</span>
        <Link href="/#projects" className="hover:text-primary">
          项目
        </Link>
        <span className="mx-2">/</span>
        <span className="text-ink-soft">{project.title}</span>
      </nav>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        {/* 封面 */}
        <div className="lg:col-span-7">
          <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
            <ProjectCover project={project} />
          </div>

          {/* 项目相册（支持点击灯箱大图预览） */}
          <ProjectGallery images={project.gallery} title={project.title} />
        </div>

        {/* 信息 */}
        <div className="lg:col-span-5">
          <h1 className="font-display text-2xl font-semibold text-ink sm:text-3xl">
            {project.title}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft sm:text-base">
            {project.summary}
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {project.tags.map((t) => (
              <Link
                key={t}
                href={`/?tag=${encodeURIComponent(t)}#projects`}
                className="rounded-md bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary hover:text-white sm:text-sm"
              >
                {t}
              </Link>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted sm:text-sm">
            <div className="flex items-center gap-4 sm:gap-6">
              <span>👁 {project.views.toLocaleString()} 次浏览</span>
              <span>更新于 {project.updatedAt}</span>
            </div>
            <ShareLinkButton title={project.title} />
          </div>

          {/* 行动区 */}
          <div className="mt-5 space-y-2.5">
            {unlocked ? (
              <div className="rounded-xl bg-success/10 px-6 py-3 text-center font-semibold text-success">
                ✅ 已兑换，可查看交付内容
              </div>
            ) : (
              <>
                {priceInfo.isPromoActive && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50/80 px-4 py-2 text-xs">
                    <div className="flex items-baseline gap-2">
                      <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {priceInfo.promoBadgeText || "限时特价"}
                      </span>
                      <span className="text-lg font-bold text-red-600">
                        {priceInfo.currentPrice}
                      </span>
                      {priceInfo.originalPrice && (
                        <span className="text-xs text-muted line-through">
                          原价 {priceInfo.originalPrice}
                        </span>
                      )}
                    </div>
                  </div>
                )}
                <PurchaseGuideModal
                  projectId={project.id}
                  projectTitle={project.title}
                  price={priceInfo.currentPrice}
                  purchaseUrl={effectivePurchaseUrl}
                  wechatQr={settings.wechat_qr}
                  groupQr={settings.group_qr}
                  contactText={settings.contact_text}
                />
                <QuickRedeemModal
                  projectId={project.id}
                  projectTitle={project.title}
                  initialEmail={user?.email ?? ""}
                />
              </>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-1 sm:gap-2.5">
              {project.demoUrl && (
                <a
                  href={project.demoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-xl border border-primary/40 px-3 py-2.5 text-center text-xs font-semibold text-primary transition-colors hover:bg-primary-soft sm:px-6 sm:py-3 sm:text-sm"
                >
                  🔗 查看在线演示
                </a>
              )}

              {project.videoId && (
                <BilibiliPlayerModal
                  videoId={project.videoId}
                  title={project.title}
                  buttonClassName="block w-full rounded-xl border border-line px-3 py-2.5 text-center text-xs font-semibold text-ink transition-colors hover:border-primary hover:text-primary sm:px-6 sm:py-3 sm:text-sm"
                />
              )}

              <div
                className={
                  Boolean(project.demoUrl) === Boolean(project.videoId)
                    ? "col-span-2 sm:col-span-1"
                    : ""
                }
              >
                <FavoriteButton
                  projectId={project.id}
                  initialFavorited={favorited}
                  loggedIn={Boolean(user)}
                />
              </div>
            </div>
          </div>

          {/* 交付内容 */}
          <div className="mt-5">
            <DeliveryBlock
              projectId={project.id}
              projectTitle={project.title}
              userEmail={user?.email ?? ""}
              delivery={{
                url: deliveryInfo?.deliveryUrl,
                code: deliveryInfo?.deliveryCode,
                note: deliveryInfo?.deliveryNote,
                file: deliveryInfo?.deliveryFile,
                files: deliveryInfo?.deliveryFiles,
                links: deliveryInfo?.deliveryLinks,
              }}
              preview={deliveryPreview}
              unlocked={unlocked}
              grant={grant}
              itemCounts={itemCounts}
              notice={notice}
              loggedIn={Boolean(user)}
              canReportIssue={canReview}
            />
          </div>
        </div>
      </div>

      {/* 详情内容模块（公开） */}
      <ProjectDetailSections detail={project.detail} />

      {/* 项目更新日志（Changelog） */}
      {changelogs.length > 0 && (
        <section
          id="changelog"
          className="mt-12 scroll-mt-20 rounded-2xl border border-line bg-surface p-6"
        >
          <h2 className="font-display text-xl font-semibold text-ink">
            📝 更新记录（Changelog）
          </h2>
          <div className="mt-4 space-y-4">
            {changelogs.map((c) => (
              <div
                key={c.id}
                className="border-l-2 border-primary/40 pl-4 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-primary-soft px-2 py-0.5 font-mono text-xs font-semibold text-primary">
                    {c.version}
                  </span>
                  <span className="text-xs text-muted">
                    {c.created_at.slice(0, 10)}
                  </span>
                </div>
                <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-ink-soft">
                  {c.content}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 已购买家真实评价 */}
      <ProjectReviews
        projectId={project.id}
        reviews={reviews}
        canReview={canReview}
        totalCount={reviewStats.total}
        avgRating={reviewStats.avg_rating}
        myReview={myReview ?? null}
      />

      {/* 相关项目 */}
      {related.length > 0 && (
        <div className="mt-16">
          <h2 className="font-display text-2xl font-semibold text-ink">
            相关项目
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((p) => (
              <ProjectCard key={p.id} project={p} categoryLabels={categoryLabels} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
