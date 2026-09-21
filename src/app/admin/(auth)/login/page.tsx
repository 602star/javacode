import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import LoginForm from "@/components/admin/LoginForm";

export const metadata = {
  title: "登录 - 管理后台",
};

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/admin");
  return <LoginForm />;
}
