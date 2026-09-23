import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

/** 系统状态：仅超管可访问（纵深防御，数据层另有 requireSuper 守卫） */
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
