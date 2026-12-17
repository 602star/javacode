import Link from "next/link";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/auth";
import ChangePassword from "@/components/admin/ChangePassword";

function lastNDays(n: number): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    out.push(`${y}-${m}-${day}`);
  }
  return out;
}

export default async function Dashboard() {
  const session = await getSession();
  const role = session?.role ?? "support";
  const isOperator = role === "super" || role === "admin";
  const isSuper = role === "super";
  const db = getDb();

  type Stats = {
    projects: number;
    published: number;
    codes: number;
    usedCodes: number;
    unusedCodes: number;
    totalViews: number;
    redeemSuccess: number;
    redeemFail: number;
    pageViews: number;
    todayViews: number;
    emails: number;
    emailsPending: number;
    users: number;
    activeGrants: number;
    revokedGrants: number;
    downloads: number;
    deniedDownloads: number;
    noDelivery: number;
    pendingIssues: number;
    pendingRenewals: number;
  };

  // 单条多标量子查询取代 17 次独立 COUNT：此前每次打开仪表盘都要查库 20+ 次
  const stats = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM projects WHERE deleted_at IS NULL) AS projects,
        (SELECT COUNT(*) FROM projects WHERE status = 'published' AND deleted_at IS NULL) AS published,
        (SELECT COUNT(*) FROM redeem_codes) AS codes,
        (SELECT COUNT(*) FROM redeem_codes WHERE status = 'used') AS usedCodes,
        (SELECT COUNT(*) FROM redeem_codes WHERE status = 'unused') AS unusedCodes,
        (SELECT COALESCE(SUM(views), 0) FROM projects WHERE deleted_at IS NULL) AS totalViews,
        (SELECT COUNT(*) FROM redeem_logs WHERE result = 'success') AS redeemSuccess,
        (SELECT COUNT(*) FROM redeem_logs WHERE result = 'fail') AS redeemFail,
        (SELECT COUNT(*) FROM page_views) AS pageViews,
        (SELECT COUNT(*) FROM page_views WHERE created_at >= date('now','localtime')) AS todayViews,
        (SELECT COUNT(*) FROM email_outbox) AS emails,
        (SELECT COUNT(*) FROM email_outbox WHERE status IN ('skipped','failed','pending')) AS emailsPending,
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM access_grants g
          WHERE g.revoked = 0
            AND (g.expires_at IS NULL OR g.expires_at > datetime('now','localtime'))) AS activeGrants,
        (SELECT COUNT(*) FROM access_grants WHERE revoked = 1) AS revokedGrants,
        (SELECT COUNT(*) FROM download_logs WHERE result = 'success') AS downloads,
        (SELECT COUNT(*) FROM download_logs WHERE result = 'denied') AS deniedDownloads,
        (SELECT COUNT(*) FROM projects
          WHERE status = 'published'
            AND deleted_at IS NULL
            AND (delivery_url IS NULL OR delivery_url = '')
            AND (delivery_note IS NULL OR delivery_note = '')
            AND (delivery_file IS NULL OR delivery_file = '')
            AND (delivery_files IS NULL OR delivery_files = '' OR delivery_files = '[]')
            AND (delivery_links IS NULL OR delivery_links = '' OR delivery_links = '[]')) AS noDelivery,
        (SELECT COUNT(*) FROM delivery_issue_reports WHERE status = 'open') AS pendingIssues,
        (SELECT COUNT(*) FROM grant_renewal_requests WHERE status = 'pending') AS pendingRenewals`
    )
    .get() as Stats;

  // 收入估算：下推为 SQL 聚合，优先使用成交价快照，历史记录回退项目标价，避免全量拉入内存
  const revRow = db
    .prepare(
      `SELECT ROUND(COALESCE(SUM(
                COALESCE(
                  g.price_snapshot,
                  CAST(REPLACE(REPLACE(COALESCE(p.price, '0'), '¥', ''), '￥', '') AS REAL),
                  0
                )
              ), 0), 2) AS total
         FROM access_grants g
         LEFT JOIN projects p ON p.id = g.project_id
        WHERE g.revoked = 0 AND g.source IN ('redeem', 'manual')`
    )
    .get() as { total: number } | undefined;
  const revenue = Number(revRow?.total ?? 0);

  // 单项目转化漏斗 Top 8（浏览 → 收藏 → 兑换，含未发卡且未过期的可用码库存）
  const funnelRows = db
    .prepare(
      `SELECT p.id, p.title, p.views, p.price,
              (SELECT COUNT(*) FROM user_favorites f WHERE f.project_id = p.id) AS favs,
              (SELECT COUNT(*) FROM access_grants g WHERE g.project_id = p.id AND g.revoked = 0) AS grants,
              (SELECT COUNT(*) FROM redeem_codes rc
                WHERE rc.project_id = p.id
                  AND rc.status = 'unused'
                  AND rc.issued_order_no IS NULL
                  AND (rc.expires_at IS NULL OR rc.expires_at > datetime('now','localtime'))) AS stock
         FROM projects p
        WHERE p.status = 'published' AND p.deleted_at IS NULL
        ORDER BY grants DESC, p.views DESC
        LIMIT 8`
    )
    .all() as Array<{
    id: string;
    title: string;
    views: number;
    price: string | null;
    favs: number;
    grants: number;
    stock: number;
  }>;

  // 近 14 天每日兑换趋势
  const days = lastNDays(14);
  const redeemDayRows = db
    .prepare(
      `SELECT date(created_at) AS day, COUNT(*) AS c
         FROM redeem_logs
        WHERE result = 'success' AND date(created_at) >= ?
        GROUP BY date(created_at)`
    )
    .all(days[0]) as Array<{ day: string; c: number }>;
  const redeemDayMap = new Map(redeemDayRows.map((r) => [r.day, r.c]));
  const redeemTrend = days.map((d) => ({ day: d, c: redeemDayMap.get(d) ?? 0 }));
  const maxRedeemTrend = Math.max(1, ...redeemTrend.map((t) => t.c));

  const cards: Array<{
    label: string;
    value: string | number;
    sub: string;
    href: string | null;
  }> = [
    {
      label: "项目总数",
      value: stats.projects,
      sub: `${stats.published} 已发布`,
      href: isOperator ? "/admin/projects" : null,
    },
    {
      label: "兑换码",
      value: stats.codes,
      sub: `${stats.unusedCodes} 未用 / ${stats.usedCodes} 已用`,
      href: isOperator ? "/admin/redeem-codes" : null,
    },
    {
      label: "今日访问",
      value: stats.todayViews,
      sub: `累计 ${stats.pageViews} 次`,
      href: isSuper ? "/admin/analytics" : null,
    },
    {
      label: "兑换成功",
      value: stats.redeemSuccess,
      sub: `${stats.redeemFail} 次失败`,
      href: "/admin/records",
    },
    {
      label: "注册用户",
      value: stats.users,
      sub: `${stats.activeGrants} 个有效凭证`,
      href: "/admin/users",
    },
    {
      label: "交付下载",
      value: stats.downloads,
      sub:
        stats.deniedDownloads > 0
          ? `${stats.deniedDownloads} 次被拒`
          : "无被拒记录",
      href: "/admin/downloads",
    },
    {
      label: "交付邮件",
      value: stats.emails,
      sub: stats.emailsPending > 0 ? `${stats.emailsPending} 封待处理` : "全部已处理",
      href: "/admin/emails",
    },
    ...(isOperator
      ? [
          {
            label: "收入估算",
            value: `¥ ${revenue.toLocaleString()}`,
            sub: "按已核销与手动凭证估算",
            href: "/admin/finance",
          },
        ]
      : []),
  ];

  // 近 14 天访问趋势
  const dayRows = db
    .prepare(
      `SELECT date(created_at) AS day, COUNT(*) AS c
       FROM page_views
       WHERE date(created_at) >= ?
       GROUP BY date(created_at)`
    )
    .all(days[0]) as Array<{ day: string; c: number }>;
  const dayMap = new Map(dayRows.map((r) => [r.day, r.c]));
  const trend = days.map((d) => ({ day: d, c: dayMap.get(d) ?? 0 }));
  const maxTrend = Math.max(1, ...trend.map((t) => t.c));

  // 热门页面 Top 8
  const topPages = db
    .prepare(
      `SELECT path, COUNT(*) AS c
       FROM page_views
       GROUP BY path
       ORDER BY c DESC
       LIMIT 8`
    )
    .all() as Array<{ path: string; c: number }>;

  const lowStockCount = funnelRows.filter((r) => r.grants > 0 && r.stock < 5).length;

  const todoItems = [
    stats.pendingIssues > 0
      ? {
          label: "待处理售后工单",
          count: stats.pendingIssues,
          href: "/admin/issues",
          tone: "border-red-200 bg-red-50 text-red-700",
        }
      : null,
    stats.pendingRenewals > 0
      ? {
          label: "待审批续期申请",
          count: stats.pendingRenewals,
          href: "/admin/grants",
          tone: "border-amber-200 bg-amber-50 text-amber-800",
        }
      : null,
    stats.emailsPending > 0
      ? {
          label: "失败/未发邮件",
          count: stats.emailsPending,
          href: "/admin/emails",
          tone: "border-amber-200 bg-amber-50 text-amber-800",
        }
      : null,
    isOperator && lowStockCount > 0
      ? {
          label: "热销项目码库存 < 5",
          count: lowStockCount,
          href: "/admin/redeem-codes",
          tone: "border-amber-200 bg-amber-50 text-amber-800",
        }
      : null,
    isOperator && stats.noDelivery > 0
      ? {
          label: "已上架但缺交付物",
          count: stats.noDelivery,
          href: "/admin/projects?ops=no_delivery",
          tone: "border-line bg-surface text-ink-soft",
        }
      : null,
  ].filter(Boolean) as Array<{
    label: string;
    count: number;
    href: string;
    tone: string;
  }>;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">仪表盘</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isOperator && (
            <>
              <Link
                href="/admin/projects"
                className="rounded-lg border border-line bg-surface px-3 py-1.5 font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
              >
                📦 项目管理
              </Link>
              <Link
                href="/admin/redeem-codes"
                className="rounded-lg border border-line bg-surface px-3 py-1.5 font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
              >
                🎟️ 批量生码
              </Link>
            </>
          )}
          <Link
            href="/admin/grants"
            className="rounded-lg border border-line bg-surface px-3 py-1.5 font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            🔑 手动发凭证
          </Link>
          <Link
            href="/admin/emails"
            className="rounded-lg border border-line bg-surface px-3 py-1.5 font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            📣 邮件群发
          </Link>
        </div>
      </div>

      {/* 今日待办中心 */}
      {todoItems.length > 0 && (
        <div className="mt-4 rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs font-semibold text-ink">📌 今日待办</div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {todoItems.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85 ${item.tone}`}
              >
                <span>{item.label}</span>
                <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[11px] font-bold">
                  {item.count}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
      <p className="mt-1 text-sm text-muted">数据总览与快捷入口</p>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) =>
          c.href ? (
            <Link
              key={c.label}
              href={c.href}
              className="rounded-2xl border border-line bg-surface p-5 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm"
            >
              <div className="text-sm text-muted">{c.label}</div>
              <div className="mt-2 font-display text-3xl font-semibold text-ink">
                {c.value}
              </div>
              <div className="mt-1 text-xs text-muted">{c.sub}</div>
            </Link>
          ) : (
            <div
              key={c.label}
              className="rounded-2xl border border-line bg-surface p-5"
            >
              <div className="text-sm text-muted">{c.label}</div>
              <div className="mt-2 font-display text-3xl font-semibold text-ink">
                {c.value}
              </div>
              <div className="mt-1 text-xs text-muted">{c.sub}</div>
            </div>
          )
        )}
      </div>

      {isOperator && stats.noDelivery > 0 && (
        <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          ⚠️ 有 <strong>{stats.noDelivery}</strong> 个已发布项目尚未配置交付内容，用户兑换后看不到下载信息。
          <Link href="/admin/projects?ops=no_delivery" className="ml-1 underline">
            前往配置
          </Link>
        </div>
      )}

      {stats.revokedGrants > 0 && (
        <div className="mt-4 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-soft">
          当前有 <strong>{stats.revokedGrants}</strong> 个已撤销的交付凭证。
          <Link href="/admin/grants?status=revoked" className="ml-1 text-primary underline">
            查看凭证
          </Link>
        </div>
      )}

      {/* 访问统计 */}
      <div className="mt-8 rounded-2xl border border-line bg-surface p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-ink">访问统计</h2>
          <span className="text-xs text-muted">近 14 天前台浏览</span>
        </div>

        {/* 柱状图 */}
        <div className="mt-5 flex h-40 items-stretch gap-1.5">
          {trend.map((t) => {
            const pct = t.c > 0 ? Math.max(8, Math.round((t.c / maxTrend) * 100)) : 0;
            return (
              <div
                key={t.day}
                className="group flex h-full flex-1 flex-col items-center gap-1"
                title={`${t.day}: ${t.c} 次`}
              >
                <span
                  className={`text-[10px] leading-none transition-opacity ${
                    t.c > 0
                      ? "text-muted opacity-70 group-hover:opacity-100"
                      : "text-muted opacity-0 group-hover:opacity-100"
                  }`}
                >
                  {t.c}
                </span>
                <div className="flex w-full flex-1 items-end">
                  <div
                    className={`w-full rounded-t transition-colors ${
                      t.c > 0
                        ? "bg-primary/75 group-hover:bg-primary"
                        : "bg-line/70 group-hover:bg-line-strong"
                    }`}
                    style={{ height: t.c > 0 ? `${pct}%` : "2px" }}
                  />
                </div>
                <span className="text-[10px] leading-none text-muted">
                  {t.day.slice(5)}
                </span>
              </div>
            );
          })}
        </div>

        {/* 热门页面 */}
        {topPages.length > 0 && (
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="text-sm font-medium text-ink-soft">热门页面</h3>
            <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {topPages.map((p) => (
                <div
                  key={p.path}
                  className="flex items-center justify-between rounded-lg bg-bg px-3 py-2 text-sm"
                >
                  <span className="truncate font-mono text-xs text-ink-soft">
                    {p.path === "/" ? "首页 /" : p.path}
                  </span>
                  <span className="ml-3 shrink-0 text-xs text-muted">
                    {p.c} 次
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 近 14 天兑换趋势 + 项目转化漏斗 */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-ink">
              兑换趋势
            </h2>
            <span className="text-xs text-muted">近 14 天成功核销</span>
          </div>
          <div className="mt-5 flex h-36 items-stretch gap-1.5">
            {redeemTrend.map((t) => {
              const pct =
                t.c > 0 ? Math.max(10, Math.round((t.c / maxRedeemTrend) * 100)) : 0;
              return (
                <div
                  key={t.day}
                  className="group flex h-full flex-1 flex-col items-center gap-1"
                  title={`${t.day}: ${t.c} 次兑换`}
                >
                  <span
                    className={`text-[10px] leading-none transition-opacity ${
                      t.c > 0
                        ? "text-muted opacity-75 group-hover:opacity-100"
                        : "text-muted opacity-0 group-hover:opacity-100"
                    }`}
                  >
                    {t.c}
                  </span>
                  <div className="flex w-full flex-1 items-end">
                    <div
                      className={`w-full rounded-t transition-colors ${
                        t.c > 0
                          ? "bg-success/80 group-hover:bg-success"
                          : "bg-line/70 group-hover:bg-line-strong"
                      }`}
                      style={{ height: t.c > 0 ? `${pct}%` : "2px" }}
                    />
                  </div>
                  <span className="text-[10px] leading-none text-muted">
                    {t.day.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-ink">
              项目转化漏斗 Top 8
            </h2>
            {isOperator && (
              <Link
                href="/admin/redeem-codes"
                className="text-xs text-primary hover:underline"
              >
                管理兑换码库存 →
              </Link>
            )}
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th className="pb-2 font-medium">项目</th>
                  <th className="pb-2 text-right font-medium">浏览</th>
                  <th className="pb-2 text-right font-medium">收藏</th>
                  <th className="pb-2 text-right font-medium">已购</th>
                  <th className="pb-2 text-right font-medium">转化率</th>
                  <th className="pb-2 text-right font-medium">码库存</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {funnelRows.map((r) => {
                  const rate =
                    r.views > 0 ? ((r.grants / r.views) * 100).toFixed(1) : "0.0";
                  return (
                    <tr key={r.id}>
                      <td className="max-w-[160px] truncate py-2 font-medium text-ink">
                        {r.title}
                      </td>
                      <td className="py-2 text-right text-ink-soft">
                        {r.views.toLocaleString()}
                      </td>
                      <td className="py-2 text-right text-ink-soft">{r.favs}</td>
                      <td className="py-2 text-right font-semibold text-success">
                        {r.grants}
                      </td>
                      <td className="py-2 text-right text-ink-soft">{rate}%</td>
                      <td className="py-2 text-right">
                        <span
                          className={
                            r.stock < 5
                              ? "rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-700"
                              : "text-ink-soft"
                          }
                        >
                          {r.stock}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="mt-8 rounded-2xl border border-line bg-surface p-6">
        <h2 className="font-display text-lg font-semibold text-ink">快捷操作</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {isOperator && (
            <>
              <Link href="/admin/projects" className="rounded-lg border border-line px-4 py-3 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary">
                ➕ 新增项目
              </Link>
              <Link href="/admin/redeem-codes" className="rounded-lg border border-line px-4 py-3 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary">
                🎟️ 生成兑换码
              </Link>
            </>
          )}
          <Link href="/admin/grants" className="rounded-lg border border-line px-4 py-3 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary">
            🔑 交付凭证
          </Link>
          {!isOperator && (
            <>
              <Link href="/admin/issues" className="rounded-lg border border-line px-4 py-3 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary">
                🛠️ 售后工单
              </Link>
              <Link href="/admin/users" className="rounded-lg border border-line px-4 py-3 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary">
                👥 用户管理
              </Link>
            </>
          )}
          {isSuper && (
            <Link href="/admin/settings" className="rounded-lg border border-line px-4 py-3 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary">
              ⚙️ 站点设置
            </Link>
          )}
        </div>
      </div>

      <div className="mt-8 max-w-md">
        <ChangePassword />
      </div>
    </div>
  );
}
