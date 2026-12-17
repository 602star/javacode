import Link from "next/link";
import { getUserSession } from "@/lib/user-auth";
import LogoutButton from "@/components/LogoutButton";
import LoginLink from "@/components/LoginLink";

/**
 * 顶栏用户区（服务端组件）。
 *
 * 旧实现是客户端组件，在 useEffect 里 fetch /api/user/me：
 * Header 出现在每个页面，于是每次页面加载都多一个请求，
 * 且先渲染 animate-pulse 骨架再切换，有明显闪烁。
 * 改为在服务端读会话，直接输出正确的首屏 HTML。
 */
export default async function UserMenu() {
  const user = await getUserSession();

  if (!user) {
    return (
      <LoginLink className="hidden rounded-lg px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:text-primary sm:block">
        登录
      </LoginLink>
    );
  }

  return (
    <div className="hidden items-center gap-1 sm:flex">
      <Link
        href="/account"
        className="rounded-lg px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:text-primary"
        title={user.nickname ? `${user.nickname} · ${user.email}` : user.email}
      >
        我的兑换
      </Link>
      <LogoutButton className="rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:text-red-600 disabled:opacity-50" />
    </div>
  );
}
