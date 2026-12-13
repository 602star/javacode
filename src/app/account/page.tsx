import type { Metadata } from "next";
import Link from "next/link";
import { getUserSession } from "@/lib/user-auth";
import { listGrantsByUser, checkGrantState } from "@/lib/grants";
import LogoutButton from "@/components/LogoutButton";
import AccountSettings from "@/components/AccountSettings";

export const metadata: Metadata = {
  title: "我的兑换 - 青戈技术小栈",
  description: "查看已兑换的项目与下载凭证。",
};

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await getUserSession();

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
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
              href="/login"
              className="rounded-lg bg-primary px-6 py-3 font-semibold text-white transition-colors hover:bg-primary-hover"
            >
              登录
            </Link>
            <Link
              href="/register"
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

      {grants.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-line-strong py-16 text-center">
          <div className="font-display text-4xl text-muted">📦</div>
          <p className="mt-3 text-ink-soft">还没有兑换记录</p>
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
            const state = checkGrantState(g);
            return (
              <div
                key={g.id}
                className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center"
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
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/project/${g.project_id}`}
                      className="truncate font-semibold text-ink hover:text-primary"
                    >
                      {g.project_title ?? g.project_id}
                    </Link>
                    {state.ok ? (
                      <span className="shrink-0 rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                        有效
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                        已失效
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                    <span>兑换于 {g.created_at}</span>
                    {g.code && <span>兑换码 {g.code}</span>}
                    {g.expires_at && <span>有效期至 {g.expires_at}</span>}
                    {g.max_downloads > 0 && (
                      <span>
                        下载 {g.download_count}/{g.max_downloads}
                      </span>
                    )}
                  </div>

                  {!state.ok && (
                    <p className="mt-2 text-xs text-amber-700">{state.message}</p>
                  )}
                </div>

                {/* 操作 */}
                <div className="flex shrink-0 flex-wrap gap-2">
                  {state.ok ? (
                    <a
                      href={`/api/download/${g.token}`}
                      className="rounded-lg bg-success px-4 py-2 text-sm font-semibold text-white transition-colors hover:opacity-90"
                    >
                      ⬇ 下载
                    </a>
                  ) : (
                    <span className="rounded-lg bg-line px-4 py-2 text-sm text-muted">
                      不可下载
                    </span>
                  )}
                  <Link
                    href={`/project/${g.project_id}`}
                    className="rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-primary hover:text-primary"
                  >
                    项目页
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
