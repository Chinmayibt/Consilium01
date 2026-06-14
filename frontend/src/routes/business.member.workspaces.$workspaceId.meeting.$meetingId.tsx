import { createFileRoute, Link } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/StatusBadge";
import { MOCK_MEETINGS, MOCK_TRANSCRIPT } from "@/lib/mock";
import { format } from "date-fns";
import { ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/business/member/workspaces/$workspaceId/meeting/$meetingId")({ component: Page });

function Page() {
  const { workspaceId, meetingId } = Route.useParams();
  const meeting = MOCK_MEETINGS.find((m) => m.id === meetingId) || MOCK_MEETINGS[0];
  return (
    <DashboardLayout role="member" workspaceId={workspaceId}>
      <Link to={`/business/member/workspaces/${workspaceId}/meetings`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} /> Back
      </Link>
      <PageHeader title={meeting.title} description={format(meeting.startTime, "EEE, MMM d HH:mm")} actions={<StatusBadge status={meeting.status} />} />
      <Card className="glass-card p-5">
        <h3 className="mb-3 font-semibold">Transcript</h3>
        <div className="space-y-3">
          {MOCK_TRANSCRIPT.map((l, i) => (
            <div key={i} className="flex gap-3">
              <div className="h-8 w-8 shrink-0 rounded-full gradient-primary text-xs font-bold text-white grid place-items-center">{l.speaker[0]}</div>
              <div><div className="text-[11px] font-semibold text-muted-foreground">{l.speaker}</div><div className="text-sm">{l.text}</div></div>
            </div>
          ))}
        </div>
      </Card>
    </DashboardLayout>
  );
}