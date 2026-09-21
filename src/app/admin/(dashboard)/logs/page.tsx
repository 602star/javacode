import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import AdminLogsTable from "@/components/admin/AdminLogsTable";

export const metadata = { title: "操作日志 - 管理后台" };

export default async function LogsPage() {
  const session = await getSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "super") redirect("/admin");

  return <AdminLogsTable />;
}