import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { PieChart, Pie, Cell, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { STATUS_LABELS, STATUS_ORDER } from "@/lib/constants";
import { useAnalytics, useTeam } from "@/lib/api/hooks/useAnalytics";
import { useTasks } from "@/lib/api/hooks/useTasks";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/analytics")({ component: Page });

const COLORS = ["hsl(215 16% 47%)", "hsl(239 84% 67%)", "hsl(38 92% 50%)", "hsl(158 64% 42%)", "hsl(0 84% 60%)"];

function Page() {
  const { workspaceId } = Route.useParams();
  const { data: analytics, isLoading: loadingAnalytics } = useAnalytics(workspaceId);
  const { data: tasks = [] } = useTasks(workspaceId);
  const { data: members = [] } = useTeam(workspaceId);

  const pieData = STATUS_ORDER.map((s) => ({
    name: STATUS_LABELS[s],
    value: tasks.filter((t) => t.status === s).length,
  }));
  const burndown = analytics?.burndown ?? [];

  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <PageHeader title="Analytics" description="How the team is shipping." />
      {loadingAnalytics ? (
        <p className="text-sm text-muted-foreground">Loading analytics…</p>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="glass-card p-5">
              <h3 className="mb-4 font-semibold">Task distribution</h3>
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={3}>
                    {pieData.map((_, i) => <Cell key={i} fill={COLORS[i]} />)}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1.5">
                {pieData.map((d, i) => (
                  <div key={d.name} className="flex items-center gap-2 text-xs">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS[i] }} />
                    <span className="flex-1">{d.name}</span>
                    <span className="font-semibold tabular-nums">{d.value}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="lg:col-span-2 glass-card p-5">
              <h3 className="mb-4 font-semibold">Velocity & burndown</h3>
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={burndown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                  <XAxis dataKey="week" stroke="hsl(215 16% 47%)" fontSize={12} />
                  <YAxis stroke="hsl(215 16% 47%)" fontSize={12} />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="planned" stroke="hsl(215 16% 47%)" strokeDasharray="4 4" strokeWidth={2} />
                  <Line type="monotone" dataKey="completed" stroke="hsl(239 84% 67%)" strokeWidth={3} dot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          </div>
          <Card className="mt-6 glass-card p-5">
            <h3 className="mb-4 font-semibold">Per-member completion</h3>
            <div className="grid gap-4 md:grid-cols-2">
              {members.map((m) => {
                const pct = Math.round((m.tasksCompleted / m.tasksAssigned) * 100);
                return (
                  <div key={m.id}>
                    <div className="mb-1.5 flex items-center justify-between">
                      <div className="flex items-center gap-2"><Avatar className="h-6 w-6"><AvatarImage src={m.avatar} /><AvatarFallback>{m.name[0]}</AvatarFallback></Avatar><span className="text-sm font-medium">{m.name}</span></div>
                      <span className="text-xs text-muted-foreground tabular-nums">{m.tasksCompleted}/{m.tasksAssigned} · {pct}%</span>
                    </div>
                    <Progress value={pct} className="h-2" />
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}
    </DashboardLayout>
  );
}
