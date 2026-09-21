import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import AdminsManager from "@/components/admin/AdminsManager";

export const metadata = { title: "管理员管理 - 管理后台" };

export default async function AdminsPage() {
  // 页面级守卫：仅隐藏菜单不算安全，必须服务端校验
  const session = await getSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "super") redirect("/admin");

  return <AdminsManager me={session.id} />;
}