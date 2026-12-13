import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import AdminNav from "@/components/admin/AdminNav";
import { getSettings } from "@/lib/settings";

export const metadata = {
  title: "管理后台",
};

export default async function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/admin/login");

  const s = getSettings();

  return (
    <div className="flex min-h-screen flex-col bg-bg lg:flex-row">
      <AdminNav
        username={session.username}
        role={session.role}
        siteName={s.site_name}
        logoText={s.site_logo_text || "青"}
      />
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}
