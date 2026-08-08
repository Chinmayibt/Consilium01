import { describe, it, expect } from "vitest";
import { mapTask } from "./mappers";
import type { Task, Priority, TaskStatus } from "../types";

// ── Sorting helpers (extracted from TaskManagerPage for testability) ────────

const PRIORITY_RANK: Record<Priority, number> = { low: 0, medium: 1, high: 2, urgent: 3 };
const STATUS_RANK: Record<TaskStatus, number> = {
  todo: 0,
  in_progress: 1,
  in_review: 2,
  blocked: 3,
  done: 4,
};

function sortTasks(
  tasks: Task[],
  field: "title" | "priority" | "status" | "dueDate",
  dir: "asc" | "desc",
): Task[] {
  return [...tasks].sort((a, b) => {
    let cmp = 0;
    if (field === "title") cmp = a.title.localeCompare(b.title);
    else if (field === "priority") cmp = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    else if (field === "status") cmp = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    else if (field === "dueDate") {
      const ad = a.dueDate?.getTime() ?? Infinity;
      const bd = b.dueDate?.getTime() ?? Infinity;
      cmp = ad - bd;
    }
    return dir === "asc" ? cmp : -cmp;
  });
}

function filterBySearch(tasks: Task[], q: string): Task[] {
  const lower = q.toLowerCase();
  return tasks.filter(
    (t) =>
      t.title.toLowerCase().includes(lower) ||
      (t.description ?? "").toLowerCase().includes(lower) ||
      (t.assignee?.name ?? "").toLowerCase().includes(lower),
  );
}

// ── Fixtures ────────────────────────────────────────────────────────────────

const rawTodo = {
  id: "1",
  title: "Alpha task",
  status: "To Do",
  priority: "low",
  is_auto_generated: false,
  description_user_set: false,
  description: null,
};

const rawInProgress = {
  id: "2",
  title: "Beta task",
  status: "In Progress",
  priority: "high",
  is_auto_generated: false,
  description_user_set: false,
  description: "Fix the login bug",
  assignee_name: "Alice",
  due_date: "2025-01-15T12:00:00.000Z",
};

const rawDone = {
  id: "3",
  title: "Zeta completed",
  status: "Done",
  priority: "urgent",
  is_auto_generated: false,
  description_user_set: false,
  description: null,
  due_date: "2025-01-20T12:00:00.000Z",
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("TaskManagerPage – sorting", () => {
  const tasks = [rawTodo, rawInProgress, rawDone].map(mapTask);

  it("sorts by title ascending", () => {
    const sorted = sortTasks(tasks, "title", "asc");
    expect(sorted.map((t) => t.title)).toEqual(["Alpha task", "Beta task", "Zeta completed"]);
  });

  it("sorts by title descending", () => {
    const sorted = sortTasks(tasks, "title", "desc");
    expect(sorted[0].title).toBe("Zeta completed");
  });

  it("sorts by priority ascending (low → urgent)", () => {
    const sorted = sortTasks(tasks, "priority", "asc");
    expect(sorted.map((t) => t.priority)).toEqual(["low", "high", "urgent"]);
  });

  it("sorts by priority descending (urgent → low)", () => {
    const sorted = sortTasks(tasks, "priority", "desc");
    expect(sorted[0].priority).toBe("urgent");
  });

  it("sorts by status ascending (todo first)", () => {
    const sorted = sortTasks(tasks, "status", "asc");
    expect(sorted[0].status).toBe("todo");
    expect(sorted[sorted.length - 1].status).toBe("done");
  });

  it("sorts by dueDate ascending – tasks without dates come last", () => {
    const sorted = sortTasks(tasks, "dueDate", "asc");
    // Alpha (no due date) should be after the two dated tasks
    expect(sorted[0].id).not.toBe("1");
    expect(sorted[sorted.length - 1].id).toBe("1");
  });
});

describe("TaskManagerPage – search filter", () => {
  const tasks = [rawTodo, rawInProgress, rawDone].map(mapTask);

  it("filters by title substring (case-insensitive)", () => {
    const result = filterBySearch(tasks, "beta");
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe("Beta task");
  });

  it("filters by assignee name", () => {
    const result = filterBySearch(tasks, "alice");
    expect(result).toHaveLength(1);
    expect(result[0].assignee?.name).toBe("Alice");
  });

  it("filters by description content", () => {
    const result = filterBySearch(tasks, "login");
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("2");
  });

  it("returns empty when nothing matches", () => {
    expect(filterBySearch(tasks, "xyznotfound")).toHaveLength(0);
  });

  it("returns all when query is empty", () => {
    // empty query: tasks that include "" – all of them
    expect(filterBySearch(tasks, "")).toHaveLength(3);
  });
});

describe("TaskManagerPage – assignee pre-filter (member view)", () => {
  const tasks = [rawTodo, rawInProgress, rawDone].map(mapTask);

  it("pre-filters by partial name match", () => {
    const filtered = tasks.filter((t) => t.assignee?.name.toLowerCase().includes("alice"));
    expect(filtered).toHaveLength(1);
    expect(filtered[0].assignee?.name).toBe("Alice");
  });

  it("falls back to all tasks when no match found", () => {
    const filtered = tasks.filter((t) => t.assignee?.name.toLowerCase().includes("nobody"));
    const displayed = filtered.length > 0 ? filtered : tasks;
    expect(displayed).toHaveLength(3);
  });
});

describe("TaskManagerPage – stat counters", () => {
  const tasks = [rawTodo, rawInProgress, rawDone].map(mapTask);

  it("counts tasks per status correctly", () => {
    const counts: Record<TaskStatus, number> = {
      todo: 0,
      in_progress: 0,
      in_review: 0,
      done: 0,
      blocked: 0,
    };
    for (const t of tasks) counts[t.status]++;
    expect(counts.todo).toBe(1);
    expect(counts.in_progress).toBe(1);
    expect(counts.done).toBe(1);
    expect(counts.in_review).toBe(0);
    expect(counts.blocked).toBe(0);
  });
});
