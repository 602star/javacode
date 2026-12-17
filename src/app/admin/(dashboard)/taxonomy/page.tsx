import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import TaxonomyManager from "@/components/admin/TaxonomyManager";
import FaqManager from "@/components/admin/FaqManager";

export const metadata = { title: "分类、标签与 FAQ - 管理后台" };

export default async function TaxonomyPage() {
  const session = await getSession();
  if (!session || session.role === "support") {
    redirect("/admin");
  }
  return (
    <>
      <TaxonomyManager />
      <FaqManager />
    </>
  );
}
