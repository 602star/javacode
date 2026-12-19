import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { hasValidAdminGate } from "@/lib/admin-gate";
import { getSettings } from "@/lib/settings";
import LoginForm from "@/components/admin/LoginForm";

export const metadata = {
  title: "登录 - 管理后台",
};

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/admin");
  if (!(await hasValidAdminGate())) notFound();
  const settings = getSettings();
  return (
    <LoginForm
      siteName={settings.site_name}
      siteLogoText={settings.site_logo_text}
    />
  );
}
