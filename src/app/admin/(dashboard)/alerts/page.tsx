import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import AlertsCenter from "@/components/admin/AlertsCenter";

export const metadata = { title: "告警中心 - 管理后台" };

export default async function AlertsPage() {
  const session = await getSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "super") redirect("/admin");

  return <AlertsCenter />;
}
