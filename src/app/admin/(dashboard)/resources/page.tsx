import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import ResourcesManager from "@/components/admin/ResourcesManager";

export default async function ResourcesPage() {
  const session = await getSession();
  if (!session || session.role === "support") {
    redirect("/admin");
  }
  return <ResourcesManager />;
}
