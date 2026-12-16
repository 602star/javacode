import GrantsManager from "@/components/admin/GrantsManager";

export const metadata = { title: "交付凭证 - 管理后台" };

export default async function GrantsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const sp = await searchParams;
  return (
    <GrantsManager
      initialQuery={(sp?.q ?? "").trim()}
      initialStatus={(sp?.status ?? "").trim()}
    />
  );
}
