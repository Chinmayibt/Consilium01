import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { MOCK_MEMBERS } from "@/lib/mock";
import { UserPlus, Mail } from "lucide-react";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/team")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <PageHeader
        title="Team"
        description="Your collaborators and their workload."
        actions={<Button size="sm" className="gradient-primary rounded-xl"><UserPlus size={14} /> Invite member</Button>}
      />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {MOCK_MEMBERS.map((m) => {
          const pct = Math.round((m.tasksCompleted / m.tasksAssigned) * 100);
          return (
            <Card key={m.id} className="glass-card hover-lift p-5">
              <div className="flex items-center gap-3">
                <Avatar className="h-12 w-12 ring-2 ring-primary/20"><AvatarImage src={m.avatar} /><AvatarFallback>{m.name[0]}</AvatarFallback></Avatar>
                <div>
                  <div className="font-semibold">{m.name}</div>
                  <div className="text-xs text-muted-foreground">{m.role}</div>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Mail size={11} /> {m.email}</div>
              <div className="mt-3 flex flex-wrap gap-1">
                {m.skills.map((s) => <Badge key={s} variant="outline" className="rounded-full">{s}</Badge>)}
              </div>
              <div className="mt-4">
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Workload</span>
                  <span className="font-semibold tabular-nums">{m.tasksCompleted}/{m.tasksAssigned}</span>
                </div>
                <Progress value={pct} className="h-1.5" />
              </div>
            </Card>
          );
        })}
      </div>
    </DashboardLayout>
  );
}
