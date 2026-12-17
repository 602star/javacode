import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import BundlesManager from "@/components/admin/BundlesManager";

export const metadata = { title: "套餐合集管理 - 管理后台" };

export default async function AdminBundlesPage() {
  const session = await getSession();
  if (!session || session.role === "support") {
    redirect("/admin");
  }
  return <BundlesManager />;
}
