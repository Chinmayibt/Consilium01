import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { TaskCard } from "@/components/TaskCard";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MOCK_TASKS, STATUS_LABELS, STATUS_ORDER } from "@/lib/mock";
import { Plus } from "lucide-react";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/tasks")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  const [filter, setFilter] = useState<string>("all");
  const filtered = filter === "all" ? MOCK_TASKS : MOCK_TASKS.filter((t) => t.status === filter);
  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <PageHeader
        title="Tasks"
        description="Everything on the team's plate, in one list."
        actions={
          <>
            <Select value={filter} onValueChange={setFilter}>
              <SelectTrigger className="w-40 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {STATUS_ORDER.map((s) => <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button size="sm" className="gradient-primary rounded-xl"><Plus size={14} /> New task</Button>
          </>
        }
      />
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((t) => <TaskCard key={t.id} task={t} />)}
      </div>
    </DashboardLayout>
  );
}
