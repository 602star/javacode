import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import SystemUpdates from "@/components/admin/SystemUpdates";

export const metadata = { title: "系统更新 - 管理后台" };

export default async function UpdatesPage() {
  const session = await getSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "super") redirect("/admin");

  return <SystemUpdates />;
}
