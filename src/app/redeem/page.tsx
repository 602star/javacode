import type { Metadata } from "next";
import Link from "next/link";
import RedeemForm from "@/components/RedeemForm";
import RedeemLookup from "@/components/RedeemLookup";
import FaqSection from "@/components/FaqSection";
import { getUserSession } from "@/lib/user-auth";
import { listFaqs } from "@/lib/faqs";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const s = getSettings();
  return {
    title: `兑换码兑换 - ${s.site_name}`,
    description: "使用购买到的兑换码，兑换对应项目源码。",
  };
}

export const dynamic = "force-dynamic";

export default async function RedeemPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const user = await getUserSession();
  const sp = await searchParams;
  const initialCode = (sp?.code ?? "").trim().toUpperCase();
  const faqs = listFaqs(true).map((f) => ({ q: f.question, a: f.answer }));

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
        <RedeemForm
          initialEmail={user?.email ?? ""}
          initialCode={initialCode}
        />
      </div>

      <RedeemLookup />

      <div className="mt-8 text-center">
        <Link
          href="/#projects"
          className="text-sm font-medium text-primary hover:underline"
        >
          ← 返回项目列表
        </Link>
      </div>

      <FaqSection compact title="兑换常见问题" items={faqs} />
    </div>
  );
}