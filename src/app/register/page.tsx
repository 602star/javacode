import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import { getUserSession } from "@/lib/user-auth";

export const metadata: Metadata = {
  title: "注册 - 青戈技术小栈",
  description: "注册账号，把兑换记录绑定到账号，跨设备查看。",
};

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  if (await getUserSession()) redirect("/account");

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
        <AuthForm mode="register" />
      </div>
    </div>
  );
}
