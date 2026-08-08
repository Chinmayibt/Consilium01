import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { TaskManagerPage } from "@/components/tasks/TaskManagerPage";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/business/member/workspaces/$workspaceId/tasks")({
  component: Page,
});

function Page() {
  const { workspaceId } = Route.useParams();
  const { user } = useAuth();

  return (
    <DashboardLayout role="member" workspaceId={workspaceId}>
      <TaskManagerPage
        workspaceId={workspaceId}
        rolePrefix="member"
        title="My Tasks"
        description="Tasks assigned to you and your workspace."
        filterToAssignee={user?.name}
      />
    </DashboardLayout>
  );
}
