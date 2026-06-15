import { Sparkles, GitPullRequest, CheckCircle2, AlertCircle, Clock, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PRIORITY_COLOR } from "@/lib/constants";
import type { Task } from "@/lib/types";

export function TaskCard({ task, onClick }: { task: Task; onClick?: () => void }) {
  const ciIcon = task.githubRef?.ci === "passing" ? CheckCircle2 : task.githubRef?.ci === "failing" ? AlertCircle : Clock;
  const CiIcon = ciIcon;

  return (
    <div
      onClick={onClick}
      className="group cursor-pointer rounded-2xl border border-border/60 bg-card p-3.5 shadow-card transition-all hover:border-primary/40 hover:shadow-elevated"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-semibold leading-snug">{task.title}</div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {task.aiGenerated && (
            <Badge variant="outline" className="gap-1 rounded-full border-primary/30 bg-primary/10 px-1.5 py-0 text-[10px] text-primary">
              <Sparkles size={10} /> AI
            </Badge>
          )}
          {task.aiGenerated && task.memoryStatus === "pending" && (
            <Badge variant="outline" className="gap-1 rounded-full border-warning/40 bg-warning/10 px-1.5 py-0 text-[10px] text-warning">
              <AlertTriangle size={10} /> Needs review
            </Badge>
          )}
          {task.aiGenerated && task.confidence != null && task.confidence < 0.9 && (
            <Badge variant="secondary" className="rounded-full px-1.5 py-0 text-[10px]">
              {Math.round(task.confidence * 100)}%
            </Badge>
          )}
        </div>
      </div>

      {task.githubRef && (
        <div className="mt-2 flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-1 text-[11px] text-muted-foreground">
          <GitPullRequest size={11} />
          <span className="font-mono">{task.githubRef.repo}#{task.githubRef.pr}</span>
          <CiIcon size={11} className={cn(
            task.githubRef.ci === "passing" && "text-success",
            task.githubRef.ci === "failing" && "text-destructive",
            task.githubRef.ci === "pending" && "text-warning",
          )} />
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-2">
        <Badge className={cn("rounded-full border-0 px-2 py-0 text-[10px] capitalize", PRIORITY_COLOR[task.priority])}>
          {task.priority}
        </Badge>
        <div className="flex items-center gap-2">
          {task.dueDate && (
            <span className="text-[11px] text-muted-foreground">{format(task.dueDate, "MMM d")}</span>
          )}
          {task.assignee && (
            <Avatar className="h-6 w-6 ring-2 ring-background">
              <AvatarImage src={task.assignee.avatar} />
              <AvatarFallback className="text-[10px]">{task.assignee.name[0]}</AvatarFallback>
            </Avatar>
          )}
        </div>
      </div>
    </div>
  );
}
