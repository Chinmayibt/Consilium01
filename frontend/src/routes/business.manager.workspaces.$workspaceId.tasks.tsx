import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { TaskManagerPage } from "@/components/tasks/TaskManagerPage";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/tasks")({
  component: Page,
});

function Page() {
  const { workspaceId } = Route.useParams();

  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <TaskManagerPage
        workspaceId={workspaceId}
        rolePrefix="manager"
        title="Tasks"
        description="Create, filter, and manage all workspace tasks."
      />
    </DashboardLayout>
  );
}
