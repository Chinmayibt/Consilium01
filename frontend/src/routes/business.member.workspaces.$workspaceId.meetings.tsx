import { createFileRoute, Link } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/StatusBadge";
import { MOCK_MEETINGS } from "@/lib/mock";
import { format } from "date-fns";
import { Video } from "lucide-react";

export const Route = createFileRoute("/business/member/workspaces/$workspaceId/meetings")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  return (
    <DashboardLayout role="member" workspaceId={workspaceId}>
      <PageHeader title="Meetings" description="All conversations you're part of." />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {MOCK_MEETINGS.map((m) => (
          <Link key={m.id} to={`/business/member/workspaces/${workspaceId}/meeting/${m.id}`}>
            <Card className="glass-card hover-lift p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-primary"><Video size={18} className="text-white" /></div>
                <StatusBadge status={m.status} />
              </div>
              <h3 className="mt-3 font-semibold">{m.title}</h3>
              <div className="mt-1 text-xs text-muted-foreground">{format(m.startTime, "MMM d HH:mm")}</div>
            </Card>
          </Link>
        ))}
      </div>
    </DashboardLayout>
  );
}
