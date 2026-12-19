import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { hasValidAdminGate } from "@/lib/admin-gate";
import AdminNav from "@/components/admin/AdminNav";
import { AdminFeedbackProvider } from "@/components/admin/AdminFeedbackProvider";
import { getSettings } from "@/lib/settings";
import { getDb } from "@/lib/db";

export const metadata = {
  title: "管理后台",
};

export default async function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) {
    if (!(await hasValidAdminGate())) notFound();
    redirect("/admin/login");
  }

  const s = getSettings();
  let pendingRenewals = 0;
  let pendingIssues = 0;
  try {
    const db = getDb();
    pendingRenewals = (
      db
        .prepare(
          "SELECT COUNT(*) AS c FROM grant_renewal_requests WHERE status = 'pending'"
        )
        .get() as { c: number }
    ).c;
    pendingIssues = (
      db
        .prepare(
          "SELECT COUNT(*) AS c FROM delivery_issue_reports WHERE status = 'open'"
        )
        .get() as { c: number }
    ).c;
  } catch {
    pendingRenewals = 0;
    pendingIssues = 0;
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg lg:flex-row">
      <AdminNav
        username={session.username}
        role={session.role}
        siteName={s.site_name}
        logoText={s.site_logo_text || "源"}
        pendingRenewals={pendingRenewals}
        pendingIssues={pendingIssues}
      />
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <AdminFeedbackProvider>{children}</AdminFeedbackProvider>
      </main>
    </div>
  );
}
