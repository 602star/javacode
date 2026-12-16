import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import { getUserSession } from "@/lib/user-auth";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const s = getSettings();
  return {
    title: `注册 - ${s.site_name}`,
    description: "注册账号，把兑换记录绑定到账号，跨设备查看。",
  };
}

export const dynamic = "force-dynamic";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const sp = await searchParams;
  const nextUrl =
    sp?.next && sp.next.startsWith("/") && !sp.next.startsWith("//")
      ? sp.next
      : undefined;
  if (await getUserSession()) redirect(nextUrl || "/account");

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <div className="text-center">
        <h1 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
          注册账号
        </h1>
        <p className="mt-3 text-ink-soft">
          把兑换记录绑定到账号，换手机、换浏览器都能找回。
        </p>
      </div>

      <div className="mt-10 rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <AuthForm mode="register" nextUrl={nextUrl} />
      </div>
    </div>
  );
}
