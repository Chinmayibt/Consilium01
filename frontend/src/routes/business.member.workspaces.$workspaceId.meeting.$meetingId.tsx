import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { MeetingInfoPanel } from "@/components/meetings/MeetingInfoPanel";
import { MeetingAttendanceTab } from "@/components/meetings/MeetingAttendanceTab";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import { useMeeting, useTranscript } from "@/lib/api/hooks/useMeetings";
import { useMeetingAttendance } from "@/lib/api/hooks/useMeetingAttendance";
import { useMeetingSocket } from "@/lib/api/hooks/useMeetingSocket";
import { format } from "date-fns";
import { ArrowLeft, ExternalLink } from "lucide-react";

export const Route = createFileRoute("/business/member/workspaces/$workspaceId/meeting/$meetingId")({ component: Page });

function Page() {
  const { workspaceId, meetingId } = Route.useParams();
  const { data: meeting, isLoading, refetch } = useMeeting(meetingId);
  const isLive = meeting?.status === "live";
  const isReady = meeting?.status === "ready";
  const isActive = isLive || isReady;
  const { data: staticTranscript = [] } = useTranscript(meetingId, !!meeting, isActive ? 2000 : 5000);
  const { lines: wsLines, setLines, connected } = useMeetingSocket(meetingId, isActive);
  const scrollRef = useRef<HTMLDivElement>(null);

  useMeetingAttendance(meetingId, isActive);

  const visibleLines =
    isActive && wsLines.length >= staticTranscript.length ? wsLines : staticTranscript;

  useEffect(() => {
    if (staticTranscript.length) setLines(staticTranscript);
  }, [staticTranscript, setLines]);

  useEffect(() => {
    if (!isActive) return;
    const t = setInterval(() => refetch(), 3000);
    return () => clearInterval(t);
  }, [isActive, refetch]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [visibleLines]);

  if (isLoading || !meeting) {
    return (
      <DashboardLayout role="member" workspaceId={workspaceId}>
        <p className="text-sm text-muted-foreground p-6">Loading…</p>
      </DashboardLayout>
    );
  }

  const url = meeting.meetingUrl ?? meeting.jitsiUrl;

  return (
    <DashboardLayout role="member" workspaceId={workspaceId}>
      <Link
        to={`/business/member/workspaces/${workspaceId}/meetings`}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} /> Back
      </Link>
      <PageHeader
        title={meeting.title}
        description={format(meeting.startTime, "EEE, MMM d HH:mm")}
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge status={meeting.status} />
            {url && (
              <Button
                size="sm"
                variant="outline"
                className="rounded-xl"
                onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
              >
                <ExternalLink size={14} /> Join
              </Button>
            )}
          </div>
        }
      />
      <MeetingInfoPanel meeting={meeting} />
      <Card className="glass-card p-5">
        <Tabs defaultValue="transcript">
          <TabsList>
            <TabsTrigger value="transcript">Transcript</TabsTrigger>
            <TabsTrigger value="summary">Summary</TabsTrigger>
            <TabsTrigger value="decisions">Decisions</TabsTrigger>
            <TabsTrigger value="attendance">Attendance</TabsTrigger>
          </TabsList>
          <TabsContent value="transcript">
            <div className="mb-3 text-xs text-muted-foreground">
              {isActive ? (connected ? "Live transcript" : "Connecting…") : "Recorded transcript"}
            </div>
            <div ref={scrollRef} className="max-h-[420px] space-y-3 overflow-y-auto rounded-xl bg-muted/30 p-4">
              {visibleLines.map((l, i) => (
                <div key={i} className="flex gap-3">
                  <div className="h-8 w-8 shrink-0 rounded-full gradient-primary text-xs font-bold text-white grid place-items-center">
                    {(l.speaker || "?")[0]}
                  </div>
                  <div>
                    {l.speaker && l.speaker !== "Speaker" && (
                      <div className="text-[11px] font-semibold text-muted-foreground">{l.speaker}</div>
                    )}
                    <div className="text-sm">{l.text}</div>
                  </div>
                </div>
              ))}
              {visibleLines.length === 0 && <p className="text-sm text-muted-foreground">No transcript available.</p>}
            </div>
          </TabsContent>
          <TabsContent value="summary">
            <p className="text-sm text-muted-foreground">{meeting.summary || "No summary yet."}</p>
          </TabsContent>
          <TabsContent value="decisions">
            <ul className="space-y-2">
              {(meeting.keyDecisions ?? []).map((d, i) => (
                <li key={i} className="text-sm text-muted-foreground">• {d}</li>
              ))}
              {!(meeting.keyDecisions?.length) && <p className="text-sm text-muted-foreground">No decisions yet.</p>}
            </ul>
          </TabsContent>
          <TabsContent value="attendance">
            <MeetingAttendanceTab meeting={meeting} />
          </TabsContent>
        </Tabs>
      </Card>
    </DashboardLayout>
  );
}
