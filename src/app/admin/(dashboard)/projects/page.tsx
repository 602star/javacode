import ProjectsManager from "@/components/admin/ProjectsManager";

export const metadata = { title: "项目管理 - 管理后台" };

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const sp = await searchParams;
  return (
    <ProjectsManager
      initialQuery={(sp?.q ?? "").trim()}
      initialStatus={(sp?.status ?? "").trim()}
    />
  );
}
