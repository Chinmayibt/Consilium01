import { useState } from "react";
import {
  DndContext, DragOverlay, PointerSensor, useSensor, useSensors,
  closestCorners, type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { useDroppable, useDraggable } from "@dnd-kit/core";
import { Sparkles, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TaskCard } from "@/components/TaskCard";
import { STATUS_LABELS, STATUS_ORDER, STATUS_ACCENT } from "@/lib/constants";
import type { Task, TaskStatus } from "@/lib/types";
import { useTasks, useMoveTask, useExtractTasks } from "@/lib/api/hooks/useTasks";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

function Column({ status, tasks }: { status: TaskStatus; tasks: Task[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div className="flex w-72 shrink-0 flex-col">
      <div className="mb-2 flex items-center gap-2 px-1">
        <span className={cn("h-1.5 w-8 rounded-full", STATUS_ACCENT[status])} />
        <h3 className="text-sm font-bold">{STATUS_LABELS[status]}</h3>
        <span className="text-xs text-muted-foreground">{tasks.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={cn(
          "flex flex-1 flex-col gap-2 rounded-2xl border-2 border-t-4 bg-muted/30 p-2 transition-colors min-h-[420px]",
          status === "todo" && "border-t-muted-foreground/40 border-transparent",
          status === "in_progress" && "border-t-primary border-transparent",
          status === "in_review" && "border-t-warning border-transparent",
          status === "done" && "border-t-success border-transparent",
          status === "blocked" && "border-t-destructive border-transparent",
          isOver && "border-primary/40 bg-primary/5",
        )}
      >
        {tasks.map((t) => <DraggableTask key={t.id} task={t} />)}
        {tasks.length === 0 && (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border/60 text-xs text-muted-foreground">
            Drop tasks here
          </div>
        )}
      </div>
    </div>
  );
}

function DraggableTask({ task }: { task: Task }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;
  return (
    <div ref={setNodeRef} style={style} {...listeners} {...attributes} className={cn(isDragging && "opacity-40")}>
      <TaskCard task={task} />
    </div>
  );
}

export function KanbanBoard({ workspaceId }: { workspaceId: string }) {
  const { data: tasks = [], isLoading } = useTasks(workspaceId);
  const moveMutation = useMoveTask(workspaceId);
  const extractMutation = useExtractTasks(workspaceId);
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const onStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const overId = e.over?.id;
    if (!overId) return;
    const newStatus = overId as TaskStatus;
    if (!STATUS_ORDER.includes(newStatus)) return;
    const taskId = String(e.active.id);
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === newStatus) return;
    moveMutation.mutate(
      { taskId, status: newStatus },
      { onError: () => toast.error("Failed to move task") },
    );
  };

  const extract = () => {
    extractMutation.mutate(undefined, {
      onSuccess: (res) => toast.success(res.message || "Extraction started"),
      onError: () => toast.error("Extraction failed"),
    });
  };

  const activeTask = tasks.find((t) => t.id === activeId);

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading board…</p>;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Drag cards between columns. AI-generated tasks are marked.</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="rounded-xl"><Plus size={14} /> New task</Button>
          <Button size="sm" className="gradient-primary rounded-xl" onClick={extract} disabled={extractMutation.isPending}>
            <Sparkles size={14} /> {extractMutation.isPending ? "Extracting…" : "Extract from meetings"}
          </Button>
        </div>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onStart} onDragEnd={onEnd}>
        <div className="flex gap-4 overflow-x-auto pb-4">
          {STATUS_ORDER.map((s) => (
            <Column key={s} status={s} tasks={tasks.filter((t) => t.status === s)} />
          ))}
        </div>
        <DragOverlay>{activeTask && <TaskCard task={activeTask} />}</DragOverlay>
      </DndContext>
    </div>
  );
}
