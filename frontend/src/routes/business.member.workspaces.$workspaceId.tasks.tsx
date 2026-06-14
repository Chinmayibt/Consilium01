import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { TaskCard } from "@/components/TaskCard";
import { MOCK_TASKS } from "@/lib/mock";

export const Route = createFileRoute("/business/member/workspaces/$workspaceId/tasks")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  return (
    <DashboardLayout role="member" workspaceId={workspaceId}>
      <PageHeader title="My Tasks" description="Everything assigned to you." />
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {MOCK_TASKS.map((t) => <TaskCard key={t.id} task={t} />)}
      </div>
    </DashboardLayout>
  );
}
