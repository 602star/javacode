import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import SystemStatus from "@/components/admin/SystemStatus";
import MaintenancePanel from "@/components/admin/MaintenancePanel";

export const metadata = { title: "系统状态 - 管理后台" };

export default async function SystemPage() {
  // 含主机名 / 路径 / PID，仅超管可见
  const session = await getSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "super") redirect("/admin");

  return (
    <div>
      <SystemStatus />
      <MaintenancePanel />
    </div>
  );
}