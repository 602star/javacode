import type { Metadata } from "next";
import ForgotPasswordForm from "@/components/ForgotPasswordForm";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const s = getSettings();
  return {
    title: `找回密码 - ${s.site_name}`,
    description: "通过注册邮箱获取一次性密码重置链接。",
  };
}

export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const sp = await searchParams;
  const nextUrl =
    sp?.next && sp.next.startsWith("/") && !sp.next.startsWith("//")
      ? sp.next
      : undefined;

  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <div className="text-center">
        <h1 className="font-display text-3xl font-semibold text-ink">
          找回密码
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          输入注册邮箱，我们将向你发送一次性密码重置链接。
        </p>
      </div>

      <ForgotPasswordForm nextUrl={nextUrl} />
    </div>
  );
}
