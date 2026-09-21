import { notFound } from "next/navigation";
import UserDetail from "@/components/admin/UserDetail";

export const metadata = { title: "用户详情 - 管理后台" };

export default async function UserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const userId = Number(id);
  if (!Number.isFinite(userId)) notFound();

  return <UserDetail id={userId} />;
}