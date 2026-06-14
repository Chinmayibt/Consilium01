import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { TaskCard } from "@/components/TaskCard";
import { EmptyState } from "@/components/EmptyState";
import { useAuth } from "@/lib/auth-context";
import { getTasksForUser, getMeetingsForUser } from "@/lib/mock";
import { StatusBadge } from "@/components/StatusBadge";
import { format, isToday } from "date-fns";
import { ListTodo, Calendar, CheckCircle2, Clock } from "lucide-react";

export const Route = createFileRoute("/business/member/workspaces/$workspaceId/dashboard")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  const { user } = useAuth();
  const userName = user?.name ?? "Member";
  const myTasks = getTasksForUser(userName);
  const myMeetings = getMeetingsForUser(userName);
  const dueToday = myTasks.filter((t) => t.dueDate && isToday(t.dueDate) && t.status !== "done").length;
  const inReview = myTasks.filter((t) => t.status === "in_review").length;
  const completed = myTasks.filter((t) => t.status === "done").length;

  return (
    <DashboardLayout role="member" workspaceId={workspaceId}>
      <PageHeader title="Your day" description={`Good to see you, ${userName}. Here's what needs your attention.`} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="glass-card p-4">
          <div className="flex items-center gap-3">
            <Clock size={18} className="text-warning" />
            <div><div className="text-2xl font-bold">{dueToday}</div><div className="text-xs text-muted-foreground">Due today</div></div>
          </div>
        </Card>
        <Card className="glass-card p-4">
          <div className="flex items-center gap-3">
            <ListTodo size={18} className="text-primary" />
            <div><div className="text-2xl font-bold">{inReview}</div><div className="text-xs text-muted-foreground">In review</div></div>
          </div>
        </Card>
        <Card className="glass-card p-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 size={18} className="text-success" />
            <div><div className="text-2xl font-bold">{completed}</div><div className="text-xs text-muted-foreground">Completed</div></div>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <h3 className="font-semibold">My tasks</h3>
          {myTasks.length === 0 ? (
            <EmptyState icon={ListTodo} title="No tasks assigned" description="You're all caught up. Check back after the next meeting." />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {myTasks.map((t) => <TaskCard key={t.id} task={t} />)}
            </div>
          )}
        </div>
        <Card className="glass-card p-5">
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><Calendar size={16} /> Upcoming meetings</h3>
          <div className="space-y-3">
            {myMeetings.length === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming meetings.</p>
            ) : (
              myMeetings.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-3">
                  <div>
                    <div className="text-sm font-medium">{m.title}</div>
                    <div className="text-xs text-muted-foreground">{format(m.startTime, "MMM d HH:mm")}</div>
                  </div>
                  <StatusBadge status={m.status} />
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </DashboardLayout>
  );
}
