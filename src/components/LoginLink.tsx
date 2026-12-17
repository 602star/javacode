"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

function LoginLinkInner({
  className,
  children,
  onClick,
  target = "/login",
}: {
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  target?: "/login" | "/register";
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  let href: string = target;
  if (
    pathname &&
    (pathname.startsWith("/project/") ||
      pathname === "/redeem" ||
      pathname === "/account")
  ) {
    const qs = searchParams?.toString();
    const current = qs ? `${pathname}?${qs}` : pathname;
    href = `${target}?next=${encodeURIComponent(current)}`;
  }

  return (
    <Link href={href} onClick={onClick} className={className}>
      {children}
    </Link>
  );
}

export default function LoginLink({
  className,
  children = "登录",
  onClick,
  target = "/login",
}: {
  className?: string;
  children?: React.ReactNode;
  onClick?: () => void;
  target?: "/login" | "/register";
}) {
  return (
    <Suspense
      fallback={
        <Link href={target} onClick={onClick} className={className}>
          {children}
        </Link>
      }
    >
      <LoginLinkInner className={className} onClick={onClick} target={target}>
        {children}
      </LoginLinkInner>
    </Suspense>
  );
}
