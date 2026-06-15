import { Brain, Check, X, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  useApproveStaging,
  useRejectStaging,
  useStagingQueue,
  useTriggerReflect,
} from "@/lib/api/hooks/useHindsight";
import { toast } from "sonner";

export function TaskReviewQueue({ workspaceId }: { workspaceId: string }) {
  const { data, isLoading, refetch } = useStagingQueue(workspaceId);
  const approve = useApproveStaging(workspaceId);
  const reject = useRejectStaging(workspaceId);
  const reflect = useTriggerReflect(workspaceId);

  const items = data?.items ?? [];

  const onApprove = (stagingId: string) => {
    approve.mutate(stagingId, {
      onSuccess: () => toast.success("Memory approved and retained"),
      onError: () => toast.error("Failed to approve memory"),
    });
  };

  const onReject = (stagingId: string) => {
    reject.mutate(
      { stagingId },
      {
        onSuccess: () => toast.success("Memory rejected"),
        onError: () => toast.error("Failed to reject memory"),
      },
    );
  };

  const onReflect = () => {
    reflect.mutate(undefined, {
      onSuccess: (res) =>
        toast.success(`Reflect complete (${res.opinion_ids.length} opinions, ${res.experience_count} experiences)`),
      onError: () => toast.error("Reflect failed"),
    });
  };

  return (
    <div className="mb-6 rounded-2xl border border-border/60 bg-card p-4 shadow-card">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain size={18} className="text-primary" />
          <h3 className="text-sm font-semibold">Memory Review Queue</h3>
          <Badge variant="outline" className="rounded-full text-[10px]">
            {items.length} pending
          </Badge>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => refetch()}>
            <RefreshCw size={14} /> Refresh
          </Button>
          <Button
            size="sm"
            className="rounded-xl gradient-primary"
            onClick={onReflect}
            disabled={reflect.isPending}
          >
            {reflect.isPending ? "Reflecting…" : "Run reflect"}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading staging queue…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No memories awaiting review. High-confidence extractions (≥90%) are auto-retained.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li
              key={item.staging_id}
              className="rounded-xl border border-border/50 bg-muted/20 p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.task_title && (
                      <span className="text-sm font-semibold">{item.task_title}</span>
                    )}
                    <Badge
                      variant="outline"
                      className={cn(
                        "rounded-full text-[10px]",
                        item.confidence >= 0.9
                          ? "border-success/40 text-success"
                          : item.confidence >= 0.65
                            ? "border-warning/40 text-warning"
                            : "border-destructive/40 text-destructive",
                      )}
                    >
                      {Math.round(item.confidence * 100)}% confidence
                    </Badge>
                    <Badge variant="secondary" className="rounded-full text-[10px] capitalize">
                      {item.network}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{item.content}</p>
                  {item.task_evidence && (
                    <p className="mt-2 rounded-md bg-muted/60 px-2 py-1 text-[11px] italic text-muted-foreground">
                      &ldquo;{item.task_evidence}&rdquo;
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg text-success hover:text-success"
                    onClick={() => onApprove(item.staging_id)}
                    disabled={approve.isPending}
                  >
                    <Check size={14} />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg text-destructive hover:text-destructive"
                    onClick={() => onReject(item.staging_id)}
                    disabled={reject.isPending}
                  >
                    <X size={14} />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
