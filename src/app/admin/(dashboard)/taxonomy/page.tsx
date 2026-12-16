import TaxonomyManager from "@/components/admin/TaxonomyManager";
import FaqManager from "@/components/admin/FaqManager";

export const metadata = { title: "分类、标签与 FAQ - 管理后台" };

export default function TaxonomyPage() {
  return (
    <>
      <TaxonomyManager />
      <FaqManager />
    </>
  );
}
