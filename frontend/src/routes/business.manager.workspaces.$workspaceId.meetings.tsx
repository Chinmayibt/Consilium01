import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/StatusBadge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MOCK_MEETINGS } from "@/lib/mock";
import { Calendar, Play, Square, Upload, Plus, Video } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/meetings")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  const [open, setOpen] = useState(false);
  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <PageHeader
        title="Meetings"
        description="Schedule, run, and review every conversation."
        actions={
          <>
            <Button variant="outline" size="sm" className="rounded-xl"><Upload size={14} /> Upload recording</Button>
            <Button size="sm" className="gradient-primary rounded-xl" onClick={() => setOpen(true)}><Plus size={14} /> New meeting</Button>
          </>
        }
      />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {MOCK_MEETINGS.map((m) => (
          <Card key={m.id} className="glass-card hover-lift p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-primary shadow-glow">
                <Video size={18} className="text-white" />
              </div>
              <StatusBadge status={m.status} />
            </div>
            <h3 className="mt-4 font-semibold leading-snug">{m.title}</h3>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Calendar size={11} /> {format(m.startTime, "MMM d, HH:mm")} {m.duration && `· ${m.duration}m`}
            </div>
            <div className="mt-3 flex -space-x-2">
              {m.participants.slice(0, 5).map((p) => (
                <Avatar key={p.id} className="h-7 w-7 ring-2 ring-background"><AvatarImage src={p.avatar} /><AvatarFallback>{p.name[0]}</AvatarFallback></Avatar>
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <Link to={`/business/manager/workspaces/${workspaceId}/meeting/${m.id}`} className="flex-1">
                <Button variant="outline" size="sm" className="w-full rounded-xl">View</Button>
              </Link>
              {m.status === "scheduled" && (
                <Button size="sm" className="gradient-primary rounded-xl" onClick={() => toast.success("Meeting started")}><Play size={14} /></Button>
              )}
              {m.status === "live" && (
                <Button size="sm" variant="destructive" className="rounded-xl" onClick={() => toast.success("Meeting ended")}><Square size={14} /></Button>
              )}
            </div>
          </Card>
        ))}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Schedule a meeting</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Title</Label><Input placeholder="Sprint review" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Date</Label><Input type="date" /></div>
              <div className="space-y-1.5"><Label>Time</Label><Input type="time" /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button className="gradient-primary" onClick={() => { setOpen(false); toast.success("Meeting scheduled"); }}>Schedule</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
