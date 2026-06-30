import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { KanbanBoard } from "@/components/kanban/KanbanBoard";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/kanban")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <PageHeader title="Kanban Board" description="Drag tasks between columns. Use Extract from meetings to sync the board." />
      <KanbanBoard workspaceId={workspaceId} showExtract />
    </DashboardLayout>
  );
}
