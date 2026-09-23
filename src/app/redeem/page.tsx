import type { Metadata } from "next";
import Link from "next/link";
import RedeemForm from "@/components/RedeemForm";

export const metadata: Metadata = {
  title: "兑换码兑换 - 青戈技术小栈",
  description: "使用购买到的兑换码，兑换对应项目源码。",
};

// 说明：页面壳（Header 里的用户区）在服务端读取会话 cookie，
// 因此本页随请求动态渲染，后台改站点设置后刷新即生效，无需额外 revalidate。

export default function RedeemPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <div className="text-center">
        <h1 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
          兑换码兑换
        </h1>
        <p className="mt-3 text-ink-soft">
          输入你在第三方平台购买到手的兑换码，即可兑换对应项目源码。
        </p>
      </div>

      <div className="mt-10 rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <RedeemForm />
      </div>

      <div className="mt-8 text-center">
        <Link
          href="/#projects"
          className="text-sm font-medium text-primary hover:underline"
        >
          ← 返回项目列表
        </Link>
      </div>
    </div>
  );
}