import { getSession } from "@/lib/auth";
import EmailsTable from "@/components/admin/EmailsTable";

export const metadata = { title: "邮件发件箱 - 管理后台" };

export default async function EmailsPage() {
  const session = await getSession();
  return <EmailsTable role={session?.role ?? "support"} />;
}
