import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import FinanceReport from "@/components/admin/FinanceReport";

export const dynamic = "force-dynamic";

export default async function AdminFinancePage() {
  const session = await getSession();
  if (!session || session.role === "support") {
    redirect("/admin");
  }
  return <FinanceReport />;
}
