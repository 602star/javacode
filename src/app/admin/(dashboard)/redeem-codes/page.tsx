import CodesManager from "@/components/admin/CodesManager";

export const metadata = { title: "兑换码管理 - 管理后台" };

export default async function RedeemCodesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const sp = await searchParams;
  return (
    <CodesManager
      initialQuery={(sp?.q ?? "").trim()}
      initialStatus={(sp?.status ?? "").trim()}
    />
  );
}
