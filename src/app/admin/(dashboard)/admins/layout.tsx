import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

/**
 * 超管专属页面的服务端守卫（纵深防御）。
 *
 * 数据层本身是安全的（/api/admin/{admins,settings,logs,system} 全部用
 * requireSuper 守卫），但页面壳对普通管理员同样渲染，只会看到一堆 403。
 * 在路由层直接重定向，让权限模型在 UI 层自洽。
 */
export default async function SuperOnlyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "super") redirect("/admin");
  return <>{children}</>;
}
