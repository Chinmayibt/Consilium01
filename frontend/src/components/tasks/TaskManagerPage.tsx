import { useState, useMemo } from "react";
import {
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Pencil,
  CheckCircle2,
  AlertCircle,
  Clock,
  Loader2,
  ChevronDown,
  ArrowUpDown,
} from "lucide-react";
import { format } from "date-fns";
import { Link } from "@tanstack/react-router";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PageHeader } from "@/components/PageHeader";
import { TaskGitReference } from "@/components/tasks/TaskGitReference";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, STATUS_ORDER, PRIORITY_COLOR, STATUS_ACCENT } from "@/lib/constants";
import type { Priority, Task, TaskStatus } from "@/lib/types";
import { useTasks, useCreateTask, useUpdateTask, useDeleteTask } from "@/lib/api/hooks/useTasks";
import { taskDescriptionForDisplay } from "@/lib/taskDescription";
import { toast } from "sonner";

const PRIORITIES: Priority[] = ["low", "medium", "high", "urgent"];

type SortKey = "due_date" | "priority" | "last_activity" | "title";
const PRIORITY_RANK: Record<Priority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};
const TASK_STATUS_BADGE: Record<TaskStatus, string> = {
  todo: "border-muted-foreground/40 text-muted-foreground",
  in_progress: "border-primary/40 text-primary",
  in_review: "border-warning/40 text-warning",
  done: "border-success/40 text-success",
  blocked: "border-destructive/40 text-destructive",
};

function CiIcon({ ci }: { ci?: "passing" | "failing" | "pending" }) {
  if (ci === "passing") return <CheckCircle2 className="h-3 w-3 text-green-500" />;
  if (ci === "failing") return <AlertCircle className="h-3 w-3 text-red-500" />;
  return <Clock className="h-3 w-3 text-yellow-500" />;
}

function TaskRow({
  task,
  workspaceId,
  rolePrefix,
  onEdit,
  onDelete,
}: {
  task: Task;
  workspaceId: string;
  rolePrefix: "manager" | "member";
  onEdit: (t: Task) => void;
  onDelete: (t: Task) => void;
}) {
  const overdue = task.dueDate && task.dueDate < new Date() && task.status !== "done";

  return (
    <div className="group flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-4 transition-all hover:border-primary/40 hover:shadow-elevated sm:flex-row sm:items-start sm:gap-4">
      {/* Status dot */}
      <div className="flex items-center gap-2 shrink-0 pt-0.5">
        <span
          className={cn("mt-1 h-2.5 w-2.5 rounded-full shrink-0", STATUS_ACCENT[task.status])}
        />
      </div>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold leading-snug">{task.title}</span>
          {task.taskKey && (
            <span className="font-mono text-[10px] text-muted-foreground">{task.taskKey}</span>
          )}
          {task.aiGenerated && (
            <Badge
              variant="outline"
              className="rounded-full border-primary/30 bg-primary/10 px-1.5 py-0 text-[10px] text-primary"
            >
              AI
            </Badge>
          )}
        </div>

        {task.description && (
          <p className="line-clamp-2 text-xs text-muted-foreground">{task.description}</p>
        )}

        {/* Git reference */}
        {task.githubRef && (
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="font-mono">
              {task.githubRef.repo}#{task.githubRef.pr}
            </span>
            <CiIcon ci={task.githubRef.ci} />
          </div>
        )}

        <TaskGitReference
          variant="card"
          taskKey={task.taskKey}
          gitEvidence={task.gitEvidenceLog}
          githubCiConclusion={task.githubCi?.conclusion}
          githubCiUpdatedAt={task.githubCi?.updatedAt}
          githubCiWorkflowUrl={task.githubCi?.workflowUrl}
          githubCiHeadSha={task.githubCi?.headSha}
          commitTitle={task.title}
        />

        {task.aiGenerated && task.sourceMeetingId && (
          <Link
            to={`/business/${rolePrefix}/workspaces/$workspaceId/meeting/$meetingId`}
            params={{ workspaceId, meetingId: task.sourceMeetingId }}
            className="flex w-fit items-center gap-1 text-[10px] text-primary hover:underline"
          >
            ↗ From meeting
          </Link>
        )}
      </div>

      {/* Meta column */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end sm:gap-1.5">
        <Badge
          variant="outline"
          className={cn("rounded-full px-2 py-0 text-[10px]", TASK_STATUS_BADGE[task.status])}
        >
          {STATUS_LABELS[task.status]}
        </Badge>
        <Badge
          className={cn(
            "rounded-full border-0 px-2 py-0 text-[10px] capitalize",
            PRIORITY_COLOR[task.priority],
          )}
        >
          {task.priority}
        </Badge>
        {task.dueDate && (
          <span
            className={cn(
              "text-[11px]",
              overdue ? "font-medium text-destructive" : "text-muted-foreground",
            )}
          >
            {overdue ? "Overdue · " : ""}
            {format(task.dueDate, "MMM d, yyyy")}
          </span>
        )}
        {task.assignee && (
          <div className="flex items-center gap-1">
            <Avatar className="h-5 w-5">
              <AvatarImage src={task.assignee.avatar} />
              <AvatarFallback className="text-[9px]">{task.assignee.name[0]}</AvatarFallback>
            </Avatar>
            <span className="text-[11px] text-muted-foreground">{task.assignee.name}</span>
          </div>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 rounded-lg"
          onClick={() => onEdit(task)}
          aria-label="Edit task"
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => onDelete(task)}
          aria-label="Delete task"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function TaskManagerPage({
  workspaceId,
  rolePrefix = "manager",
  title = "Tasks",
  description = "Create, filter, and manage all workspace tasks.",
  filterToAssignee,
}: {
  workspaceId: string;
  rolePrefix?: "manager" | "member";
  title?: string;
  description?: string;
  /** When set, pre-filters to tasks matching this assignee name. */
  filterToAssignee?: string;
}) {
  const { data: tasks = [], isLoading } = useTasks(workspaceId);
  const createMutation = useCreateTask(workspaceId);
  const updateMutation = useUpdateTask(workspaceId);
  const deleteMutation = useDeleteTask(workspaceId);

  // ─── Create dialog state ────────────────────────────────────────────────
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");

  // ─── Edit dialog state ──────────────────────────────────────────────────
  const [editOpen, setEditOpen] = useState(false);
  const [editTask, setEditTask] = useState<Task | null>(null);
  const [dTitle, setDTitle] = useState("");
  const [dDescription, setDDescription] = useState("");
  const [dStatus, setDStatus] = useState<TaskStatus>("todo");
  const [dPriority, setDPriority] = useState<Priority>("medium");
  const [dAssigneeName, setDAssigneeName] = useState("");
  const [dDue, setDDue] = useState("");

  // ─── Delete dialog state ────────────────────────────────────────────────
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);

  // ─── Filters & sort ─────────────────────────────────────────────────────
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<TaskStatus | "all">("all");
  const [filterPriority, setFilterPriority] = useState<Priority | "all">("all");
  const [sortKey, setSortKey] = useState<SortKey>("last_activity");

  // ─── Derived list ───────────────────────────────────────────────────────
  const displayed = useMemo(() => {
    let list = tasks;

    if (filterToAssignee) {
      const needle = filterToAssignee.toLowerCase().split(" ")[0];
      list = list.filter((t) => t.assignee?.name.toLowerCase().includes(needle));
      if (list.length === 0) list = tasks; // fall back to all if no personal match
    }

    if (filterStatus !== "all") list = list.filter((t) => t.status === filterStatus);
    if (filterPriority !== "all") list = list.filter((t) => t.priority === filterPriority);

    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.description?.toLowerCase().includes(q) ||
          t.taskKey?.toLowerCase().includes(q) ||
          t.assignee?.name.toLowerCase().includes(q),
      );
    }

    return [...list].sort((a, b) => {
      if (sortKey === "due_date") {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.getTime() - b.dueDate.getTime();
      }
      if (sortKey === "priority") {
        return PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
      }
      if (sortKey === "title") {
        return a.title.localeCompare(b.title);
      }
      // last_activity (default)
      const aTime = a.lastActivityAt?.getTime() ?? 0;
      const bTime = b.lastActivityAt?.getTime() ?? 0;
      return bTime - aTime;
    });
  }, [tasks, search, filterStatus, filterPriority, sortKey, filterToAssignee]);

  // ─── Handlers ───────────────────────────────────────────────────────────
  const openCreate = () => {
    setNewTitle("");
    setCreateOpen(true);
  };

  const submitCreate = () => {
    if (!newTitle.trim()) return;
    createMutation.mutate(newTitle.trim(), {
      onSuccess: () => {
        setCreateOpen(false);
        toast.success("Task created");
      },
      onError: () => toast.error("Failed to create task"),
    });
  };

  const openEdit = (task: Task) => {
    setEditTask(task);
    setDTitle(task.title);
    setDDescription(task.description ?? "");
    setDStatus(task.status);
    setDPriority(task.priority);
    setDAssigneeName(task.assignee?.name ?? "");
    setDDue(task.dueDate ? task.dueDate.toISOString().slice(0, 10) : "");
    setEditOpen(true);
  };

  const submitEdit = () => {
    if (!editTask || !dTitle.trim()) return;
    updateMutation.mutate(
      {
        taskId: editTask.id,
        data: {
          title: dTitle.trim(),
          description: dDescription.trim() || "",
          status: dStatus,
          priority: dPriority,
          assignee_name: dAssigneeName.trim() || null,
          due_date: dDue.trim() ? `${dDue.trim()}T12:00:00.000Z` : null,
        },
      },
      {
        onSuccess: () => {
          setEditOpen(false);
          setEditTask(null);
          toast.success("Task updated");
        },
        onError: () => toast.error("Failed to update task"),
      },
    );
  };

  const confirmDelete = () => {
    if (!deleteTask) return;
    deleteMutation.mutate(deleteTask.id, {
      onSuccess: () => {
        setDeleteTask(null);
        toast.success("Task deleted");
      },
      onError: () => toast.error("Failed to delete task"),
    });
  };

  const displayDescription = useMemo(() => {
    if (!editTask) return null;
    return taskDescriptionForDisplay(
      dDescription,
      Boolean(editTask.aiGenerated),
      editTask.descriptionUserSet,
    );
  }, [editTask, dDescription]);

  // ─── Counts by status (for filter badges) ───────────────────────────────
  const countByStatus = useMemo(() => {
    const map: Partial<Record<TaskStatus, number>> = {};
    for (const t of tasks) map[t.status] = (map[t.status] ?? 0) + 1;
    return map;
  }, [tasks]);

  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        actions={
          <Button size="sm" className="gradient-primary rounded-xl" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            New task
          </Button>
        }
      />

      {/* ── Toolbar ─────────────────────────────────────────────────────── */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks…"
            className="rounded-xl pl-9"
          />
        </div>

        {/* Status filter */}
        <Select
          value={filterStatus}
          onValueChange={(v) => setFilterStatus(v as typeof filterStatus)}
        >
          <SelectTrigger className="w-[150px] rounded-xl">
            <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" />
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {STATUS_ORDER.map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABELS[s]}
                {countByStatus[s] != null && (
                  <span className="ml-1.5 text-muted-foreground">({countByStatus[s]})</span>
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Priority filter */}
        <Select
          value={filterPriority}
          onValueChange={(v) => setFilterPriority(v as typeof filterPriority)}
        >
          <SelectTrigger className="w-[150px] rounded-xl">
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All priorities</SelectItem>
            {PRIORITIES.map((p) => (
              <SelectItem key={p} value={p} className="capitalize">
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Sort */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="rounded-xl">
              <ArrowUpDown className="mr-1.5 h-3.5 w-3.5" />
              Sort
              <ChevronDown className="ml-1 h-3 w-3 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Sort by</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {(
              [
                ["last_activity", "Last activity"],
                ["due_date", "Due date"],
                ["priority", "Priority"],
                ["title", "Title"],
              ] as [SortKey, string][]
            ).map(([key, label]) => (
              <DropdownMenuItem
                key={key}
                onClick={() => setSortKey(key)}
                className={cn(sortKey === key && "font-semibold text-primary")}
              >
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* ── Summary chips ───────────────────────────────────────────────── */}
      <div className="mb-4 flex flex-wrap gap-2 text-xs text-muted-foreground">
        <span>
          {displayed.length} task{displayed.length !== 1 ? "s" : ""}
        </span>
        {(filterStatus !== "all" || filterPriority !== "all" || search) && (
          <button
            className="text-primary hover:underline"
            onClick={() => {
              setFilterStatus("all");
              setFilterPriority("all");
              setSearch("");
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {/* ── Task list ───────────────────────────────────────────────────── */}
      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading tasks…
        </div>
      ) : displayed.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 p-10 text-center text-sm text-muted-foreground">
          {search || filterStatus !== "all" || filterPriority !== "all"
            ? "No tasks match your filters."
            : "No tasks yet. Create one to get started."}
        </div>
      ) : (
        <div className="space-y-2">
          {displayed.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              workspaceId={workspaceId}
              rolePrefix={rolePrefix}
              onEdit={openEdit}
              onDelete={(t) => setDeleteTask(t)}
            />
          ))}
        </div>
      )}

      {/* ── Create task dialog ──────────────────────────────────────────── */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>Give this task a title to get started.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="new-task-title">Title</Label>
            <Input
              id="new-task-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Update API documentation"
              onKeyDown={(e) => e.key === "Enter" && submitCreate()}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitCreate} disabled={!newTitle.trim() || createMutation.isPending}>
              {createMutation.isPending ? "Creating…" : "Create task"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Edit task dialog ────────────────────────────────────────────── */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit task</DialogTitle>
            <DialogDescription>Update task details.</DialogDescription>
          </DialogHeader>
          {editTask && (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="edit-task-title">Title</Label>
                <Input
                  id="edit-task-title"
                  value={dTitle}
                  onChange={(e) => setDTitle(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-task-desc">Description</Label>
                <Textarea
                  id="edit-task-desc"
                  value={dDescription}
                  onChange={(e) => setDDescription(e.target.value)}
                  placeholder={displayDescription ? undefined : "Add a description…"}
                  rows={3}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label>Status</Label>
                  <Select value={dStatus} onValueChange={(v) => setDStatus(v as TaskStatus)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUS_ORDER.map((s) => (
                        <SelectItem key={s} value={s}>
                          {STATUS_LABELS[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Priority</Label>
                  <Select value={dPriority} onValueChange={(v) => setDPriority(v as Priority)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRIORITIES.map((p) => (
                        <SelectItem key={p} value={p} className="capitalize">
                          {p}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="edit-assignee">Assignee</Label>
                  <Input
                    id="edit-assignee"
                    value={dAssigneeName}
                    onChange={(e) => setDAssigneeName(e.target.value)}
                    placeholder="Name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-due">Due date</Label>
                  <Input
                    id="edit-due"
                    type="date"
                    value={dDue}
                    onChange={(e) => setDDue(e.target.value)}
                  />
                </div>
              </div>
              {editTask.taskKey && (
                <TaskGitReference
                  variant="dialog"
                  taskKey={editTask.taskKey}
                  gitEvidence={editTask.gitEvidenceLog}
                  githubCiConclusion={editTask.githubCi?.conclusion}
                  githubCiUpdatedAt={editTask.githubCi?.updatedAt}
                  githubCiWorkflowUrl={editTask.githubCi?.workflowUrl}
                  githubCiHeadSha={editTask.githubCi?.headSha}
                  commitTitle={editTask.title}
                />
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitEdit} disabled={!dTitle.trim() || updateMutation.isPending}>
              {updateMutation.isPending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete confirmation ─────────────────────────────────────────── */}
      <AlertDialog open={!!deleteTask} onOpenChange={(open) => !open && setDeleteTask(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete task?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{deleteTask?.title}&rdquo; will be permanently removed. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
