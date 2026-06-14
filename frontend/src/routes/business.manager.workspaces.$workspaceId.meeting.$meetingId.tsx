import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/StatusBadge";
import { MOCK_MEETINGS, MOCK_TRANSCRIPT, MOCK_TASKS } from "@/lib/mock";
import { TaskCard } from "@/components/TaskCard";
import { Mic, MicOff, Send, ArrowLeft, Sparkles } from "lucide-react";
import { format } from "date-fns";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/meeting/$meetingId")({ component: Page });

function Page() {
  const { workspaceId, meetingId } = Route.useParams();
  const meeting = MOCK_MEETINGS.find((m) => m.id === meetingId) || MOCK_MEETINGS[0];
  const tasks = MOCK_TASKS.filter((t) => t.meetingId === meetingId);
  const [muted, setMuted] = useState(false);
  const [q, setQ] = useState("");
  const [visibleLines, setVisibleLines] = useState(MOCK_TRANSCRIPT.slice(0, 3));
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (meeting.status !== "live") { setVisibleLines(MOCK_TRANSCRIPT); return; }
    let i = 3;
    const id = setInterval(() => {
      if (i >= MOCK_TRANSCRIPT.length) { clearInterval(id); return; }
      setVisibleLines((prev) => [...prev, MOCK_TRANSCRIPT[i]]);
      i++;
    }, 2200);
    return () => clearInterval(id);
  }, [meeting.status]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [visibleLines]);

  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <Link to={`/business/manager/workspaces/${workspaceId}/meetings`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} /> Back to meetings
      </Link>
      <PageHeader
        title={meeting.title}
        description={`${format(meeting.startTime, "EEE, MMM d, HH:mm")}${meeting.duration ? ` · ${meeting.duration} min` : ""}`}
        actions={<StatusBadge status={meeting.status} />}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 glass-card p-5">
          <Tabs defaultValue="transcript">
            <TabsList>
              <TabsTrigger value="transcript">Transcript</TabsTrigger>
              <TabsTrigger value="summary">Summary</TabsTrigger>
              <TabsTrigger value="actions">Action items</TabsTrigger>
              <TabsTrigger value="qa">Q&A</TabsTrigger>
            </TabsList>
            <TabsContent value="transcript">
              <div className="mb-3 flex items-center justify-between">
                <div className="text-xs text-muted-foreground">{meeting.status === "live" ? "Listening…" : "Recorded transcript"}</div>
                <Button size="sm" variant="outline" className="rounded-xl" onClick={() => setMuted((v) => !v)}>
                  {muted ? <><MicOff size={14} /> Unmute</> : <><Mic size={14} /> Mute</>}
                </Button>
              </div>
              <div ref={scrollRef} className="max-h-[420px] space-y-3 overflow-y-auto rounded-xl bg-muted/30 p-4">
                {visibleLines.map((l, i) => (
                  <div key={i} className="flex gap-3 animate-fade-in">
                    <div className="h-8 w-8 shrink-0 rounded-full gradient-primary text-xs font-bold text-white grid place-items-center">{l.speaker[0]}</div>
                    <div>
                      <div className="text-[11px] font-semibold text-muted-foreground">{l.speaker}</div>
                      <div className="text-sm">{l.text}</div>
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>
            <TabsContent value="summary">
              <p className="text-sm leading-relaxed text-muted-foreground">{meeting.summary || "Summary will be available after the meeting ends."}</p>
            </TabsContent>
            <TabsContent value="actions">
              <div className="space-y-2">
                {tasks.length === 0 && <div className="text-sm text-muted-foreground">No action items extracted yet.</div>}
                {tasks.map((t) => <TaskCard key={t.id} task={t} />)}
              </div>
            </TabsContent>
            <TabsContent value="qa">
              <p className="text-sm text-muted-foreground">Ask follow-ups about decisions, owners, and timelines.</p>
            </TabsContent>
          </Tabs>
        </Card>

        <div className="space-y-6">
          <Card className="glass-card p-5">
            <h3 className="mb-3 font-semibold">Participants</h3>
            <div className="space-y-2">
              {meeting.participants.map((p) => (
                <div key={p.id} className="flex items-center gap-2">
                  <Avatar className="h-7 w-7"><AvatarImage src={p.avatar} /><AvatarFallback>{p.name[0]}</AvatarFallback></Avatar>
                  <span className="text-sm">{p.name}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card className="glass-card p-5">
            <h3 className="mb-1 flex items-center gap-2 font-semibold"><Sparkles size={16} className="text-primary" /> Ask about this meeting</h3>
            <p className="mb-3 text-xs text-muted-foreground">Get instant answers, summaries, and decisions.</p>
            <div className="flex gap-2">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="What did Leo commit to?" className="rounded-xl" />
              <Button size="icon" className="gradient-primary rounded-xl"><Send size={14} /></Button>
            </div>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
