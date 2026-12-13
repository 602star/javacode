import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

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
