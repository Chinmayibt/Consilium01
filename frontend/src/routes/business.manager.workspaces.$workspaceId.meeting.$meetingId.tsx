import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { MeetingInfoPanel } from "@/components/meetings/MeetingInfoPanel";
import { MeetingAttendanceTab } from "@/components/meetings/MeetingAttendanceTab";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/StatusBadge";
import { TaskCard } from "@/components/TaskCard";
import { useMeeting, useTranscript } from "@/lib/api/hooks/useMeetings";
import { useMeetingMutations } from "@/lib/api/hooks/useMeetingMutations";
import { useMeetingAttendance } from "@/lib/api/hooks/useMeetingAttendance";
import { useMeetingSocket } from "@/lib/api/hooks/useMeetingSocket";
import { useTasks } from "@/lib/api/hooks/useTasks";
import { getAccessToken, formatApiError } from "@/lib/api/client";
import { startDesktopAgent, stopDesktopAgent, DAEMON_START_CMD } from "@/lib/desktopAgent";
import { sendCopilotMessage } from "@/lib/api/services/copilot";
import { ArrowLeft, ExternalLink, Loader2, Send, Sparkles, Square, Trash2 } from "lucide-react";
import { formatTranscriptText } from "@/lib/api/mappers";
import { safeFormatDate } from "@/lib/safe-dates";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/meeting/$meetingId")({ component: Page });

function Page() {
  const { workspaceId, meetingId } = Route.useParams();
  const navigate = useNavigate();
  const { data: meeting, isLoading, isError, refetch } = useMeeting(meetingId);
  const { data: tasks = [] } = useTasks(workspaceId);
  const { start, stop, cancel, reprocess, remove } = useMeetingMutations(workspaceId);
  const meetingTasks = tasks.filter((t) => t.meetingId === meetingId);
  const isLive = meeting?.status === "live";
  const isReady = meeting?.status === "ready";
  const isActive = isLive || isReady;
  const { data: staticTranscript = [] } = useTranscript(meetingId, !!meeting, isActive ? 2000 : 5000);
  const { lines: wsLines, setLines, connected } = useMeetingSocket(meetingId, isActive);
  const [q, setQ] = useState("");
  const [qaLoading, setQaLoading] = useState(false);
  const [qaReply, setQaReply] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useMeetingAttendance(meetingId, isActive);

  const visibleLines =
    isActive && wsLines.length >= staticTranscript.length ? wsLines : staticTranscript;
  const transcriptText = formatTranscriptText(visibleLines);

  useEffect(() => {
    if (staticTranscript.length) setLines(staticTranscript);
  }, [staticTranscript, setLines]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [transcriptText]);

  useEffect(() => {
    if (!isActive) return;
    const t = setInterval(() => refetch(), 3000);
    return () => clearInterval(t);
  }, [isActive, refetch]);

  useEffect(() => {
    if (meeting?.status === "ended" && !meeting.summary) {
      const t = setInterval(() => refetch(), 3000);
      return () => clearInterval(t);
    }
  }, [meeting?.status, meeting?.summary, refetch]);

  const onStart = async () => {
    try {
      const updated = await start.mutateAsync(meetingId);
      const url = updated.meetingUrl ?? updated.jitsiUrl;
      if (url) window.open(url, "_blank", "noopener,noreferrer");

      const accessToken = getAccessToken();
      if (accessToken) {
        const started = await startDesktopAgent(meetingId, accessToken);
        if (started) {
          toast.success("Meeting started — transcribing");
        } else {
          toast.warning("Meeting started — start the audio daemon to transcribe", {
            description: DAEMON_START_CMD,
          });
        }
      } else {
        toast.success("Meeting ready");
      }
    } catch (err) {
      toast.error(formatApiError(err, "Could not start meeting"));
    }
  };

  const onStop = async () => {
    try {
      await stop.mutateAsync(meetingId);
      await stopDesktopAgent();
      toast.success("Meeting ended — summary and Kanban tasks are syncing…");
    } catch (err) {
      toast.error(formatApiError(err, "Could not stop meeting"));
    }
  };

  const onCancel = async () => {
    try {
      await cancel.mutateAsync(meetingId);
      await stopDesktopAgent();
      toast.success("Meeting cancelled");
    } catch (err) {
      toast.error(formatApiError(err, "Could not cancel meeting"));
    }
  };

  const needsReprocess =
    meeting?.status === "ended" &&
    (meeting.summary?.includes("GROQ_API_KEY not set") ||
      meeting.summary?.includes("AI summary unavailable"));

  const onReprocess = async () => {
    try {
      await reprocess.mutateAsync(meetingId);
      await refetch();
      toast.success("Summary and tasks regenerated");
    } catch (err) {
      toast.error(formatApiError(err, "Could not regenerate summary"));
    }
  };

  const onDelete = async () => {
    try {
      if (isLive) {
        await stopDesktopAgent();
      }
      const res = await remove.mutateAsync(meetingId);
      toast.success(res.message ?? "Meeting deleted");
      navigate({ to: `/business/manager/workspaces/${workspaceId}/meetings` });
    } catch (err) {
      toast.error(formatApiError(err, "Could not delete meeting"));
    }
  };

  const onAsk = async () => {
    if (!q.trim() || qaLoading) return;
    setQaLoading(true);
    try {
      const res = await sendCopilotMessage(workspaceId, q.trim(), meetingId);
      setQaReply(res.content);
      setQ("");
    } catch (err) {
      toast.error(formatApiError(err, "Could not get answer"));
    } finally {
      setQaLoading(false);
    }
  };

  if (isError) {
    return (
      <DashboardLayout role="manager" workspaceId={workspaceId}>
        <div className="p-6 text-center">
          <p className="text-sm text-muted-foreground">Could not load this meeting.</p>
          <Button size="sm" className="mt-3 rounded-xl" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  if (isLoading || !meeting) {
    return (
      <DashboardLayout role="manager" workspaceId={workspaceId}>
        <p className="text-sm text-muted-foreground p-6">Loading meeting…</p>
      </DashboardLayout>
    );
  }

  const url = meeting.meetingUrl ?? meeting.jitsiUrl;

  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <Link
        to={`/business/manager/workspaces/${workspaceId}/meetings`}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} /> Back to meetings
      </Link>
      <PageHeader
        title={meeting.title}
        description={`${safeFormatDate(meeting.startTime, "EEE, MMM d, HH:mm")}${meeting.duration ? ` · ${Math.round(meeting.duration / 60)} min` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
            {meeting.status === "scheduled" && (
              <Button size="sm" className="gradient-primary rounded-xl" onClick={onStart} disabled={start.isPending}>
                {start.isPending ? <Loader2 size={14} className="animate-spin" /> : null}
                Start meeting
              </Button>
            )}
            {isReady && (
              <Button size="sm" variant="outline" className="rounded-xl" onClick={onCancel} disabled={cancel.isPending}>
                Cancel
              </Button>
            )}
            {isLive && (
              <Button size="sm" variant="destructive" className="rounded-xl" onClick={onStop} disabled={stop.isPending}>
                <Square size={14} /> Stop meeting
              </Button>
            )}
            {!isLive && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-xl text-destructive hover:text-destructive"
                    disabled={remove.isPending}
                  >
                    {remove.isPending ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    Delete
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete {meeting.title}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This removes the meeting and all related tasks, transcript, summary, and
                      pending agent or memory reviews from the project. This cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      onClick={onDelete}
                    >
                      Delete meeting
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        }
      />

      <MeetingInfoPanel meeting={meeting} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 glass-card p-5">
          <Tabs defaultValue="transcript">
            <TabsList>
              <TabsTrigger value="transcript">Transcript</TabsTrigger>
              <TabsTrigger value="summary">Summary</TabsTrigger>
              <TabsTrigger value="actions">Action items</TabsTrigger>
              <TabsTrigger value="decisions">Decisions</TabsTrigger>
              <TabsTrigger value="attendance">Attendance</TabsTrigger>
              <TabsTrigger value="qa">Q&A</TabsTrigger>
            </TabsList>
            <TabsContent value="transcript">
              <div className="mb-3 text-xs text-muted-foreground">
                {isActive ? (connected ? "Listening…" : "Connecting…") : "Recorded transcript"}
              </div>
              <div ref={scrollRef} className="max-h-[420px] overflow-y-auto rounded-xl bg-muted/30 p-4">
                {transcriptText ? (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed">{transcriptText}</p>
                ) : (
                  <p className="text-sm text-muted-foreground">No transcript yet.</p>
                )}
              </div>
            </TabsContent>
            <TabsContent value="summary">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                {meeting.status === "ended" && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-xl"
                    onClick={onReprocess}
                    disabled={reprocess.isPending}
                  >
                    {reprocess.isPending ? (
                      <>
                        <Loader2 size={14} className="animate-spin" /> Regenerating…
                      </>
                    ) : (
                      "Regenerate summary"
                    )}
                  </Button>
                )}
                {needsReprocess && (
                  <span className="text-xs text-warning">
                    Previous run had no Groq key — click regenerate after configuring GROQ_API_KEY
                  </span>
                )}
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {meeting.summary || "Summary will be available after the meeting ends."}
              </p>
            </TabsContent>
            <TabsContent value="actions">
              <div className="space-y-2">
                {(meeting.actionItems ?? []).map((item, i) => (
                  <p key={i} className="text-sm text-muted-foreground">• {item}</p>
                ))}
                {meetingTasks.map((t) => <TaskCard key={t.id} task={t} workspaceId={workspaceId} />)}
                {meetingTasks.length === 0 && !(meeting.actionItems?.length) && (
                  <div className="text-sm text-muted-foreground">No action items extracted yet.</div>
                )}
              </div>
            </TabsContent>
            <TabsContent value="decisions">
              <ul className="space-y-2">
                {(meeting.keyDecisions ?? []).map((d, i) => (
                  <li key={i} className="text-sm text-muted-foreground">• {d}</li>
                ))}
                {!(meeting.keyDecisions?.length) && (
                  <p className="text-sm text-muted-foreground">No decisions recorded yet.</p>
                )}
              </ul>
            </TabsContent>
            <TabsContent value="attendance">
              <MeetingAttendanceTab meeting={meeting} />
            </TabsContent>
            <TabsContent value="qa">
              <p className="mb-3 text-sm text-muted-foreground">Ask follow-ups about decisions, owners, and timelines.</p>
              {qaReply && (
                <div className="mb-3 rounded-xl bg-muted/30 p-3 text-sm">{qaReply}</div>
              )}
              <div className="flex gap-2">
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="What did Leo commit to?"
                  className="rounded-xl"
                  onKeyDown={(e) => e.key === "Enter" && onAsk()}
                />
                <Button size="icon" className="gradient-primary rounded-xl" onClick={onAsk} disabled={qaLoading}>
                  {qaLoading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </Card>
        <Card className="glass-card p-5">
          <h3 className="mb-1 flex items-center gap-2 font-semibold">
            <Sparkles size={16} className="text-primary" /> Ask about this meeting
          </h3>
          <p className="mb-3 text-xs text-muted-foreground">Get instant answers, summaries, and decisions.</p>
          {qaReply && <p className="mb-3 text-sm text-muted-foreground">{qaReply}</p>}
          <div className="flex gap-2">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="What decisions were made?"
              className="rounded-xl"
              onKeyDown={(e) => e.key === "Enter" && onAsk()}
            />
            <Button size="icon" className="gradient-primary rounded-xl" onClick={onAsk} disabled={qaLoading}>
              <Send size={14} />
            </Button>
          </div>
        </Card>
      </div>
    </DashboardLayout>
  );
}
