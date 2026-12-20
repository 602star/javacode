import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import TrafficAnalytics from "@/components/admin/TrafficAnalytics";

export const metadata = { title: "访问分析 - 管理后台" };

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "super") redirect("/admin");

  return <TrafficAnalytics initial={await searchParams} />;
}
