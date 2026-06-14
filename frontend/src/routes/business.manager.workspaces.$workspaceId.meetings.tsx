import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { NewMeetingDialog } from "@/components/meetings/NewMeetingDialog";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import { useMeetings } from "@/lib/api/hooks/useMeetings";
import { Calendar, Plus } from "lucide-react";
import { format } from "date-fns";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/meetings")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  const { data: meetings = [], isLoading } = useMeetings(workspaceId);
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <PageHeader
        title="Meetings"
        description="Schedule, join, and review every sync."
        actions={
          <Button size="sm" className="gradient-primary rounded-xl" onClick={() => setDialogOpen(true)}>
            <Plus size={14} /> New meeting
          </Button>
        }
      />
      <NewMeetingDialog workspaceId={workspaceId} open={dialogOpen} onOpenChange={setDialogOpen} />
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading meetings…</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {meetings.map((m) => (
            <Link key={m.id} to={`/business/manager/workspaces/${workspaceId}/meeting/${m.id}`}>
              <Card className="glass-card hover-lift p-5 cursor-pointer">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent"><Calendar size={16} /></div>
                    <div>
                      <h3 className="font-semibold">{m.title}</h3>
                      <p className="text-xs text-muted-foreground">{format(m.startTime, "EEE, MMM d · HH:mm")}</p>
                    </div>
                  </div>
                  <StatusBadge status={m.status} />
                </div>
                {m.summary && <p className="mt-3 text-sm text-muted-foreground line-clamp-2">{m.summary}</p>}
              </Card>
            </Link>
          ))}
          {meetings.length === 0 && <p className="text-sm text-muted-foreground">No meetings yet.</p>}
        </div>
      )}
    </DashboardLayout>
  );
}
