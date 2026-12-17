import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import ProjectsManager from "@/components/admin/ProjectsManager";

export const metadata = { title: "项目管理 - 管理后台" };

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; ops?: string }>;
}) {
  const session = await getSession();
  if (!session || session.role === "support") {
    redirect("/admin");
  }
  const sp = await searchParams;
  return (
    <ProjectsManager
      initialQuery={(sp?.q ?? "").trim()}
      initialStatus={(sp?.status ?? "").trim()}
      initialOpsFilter={(sp?.ops ?? "").trim()}
    />
  );
}
