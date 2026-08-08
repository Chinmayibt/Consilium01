import { describe, it, expect, vi, beforeEach } from "vitest";
import { deleteTask, createTask } from "../services/tasks";

// ─── Mock the API client ──────────────────────────────────────────────────────
vi.mock("../client", () => ({
  apiFetch: vi.fn(),
}));

import { apiFetch } from "../client";
const mockApiFetch = vi.mocked(apiFetch);

// ─── deleteTask ───────────────────────────────────────────────────────────────
describe("deleteTask", () => {
  beforeEach(() => vi.clearAllMocks());

  it("calls DELETE /tasks/:id", async () => {
    mockApiFetch.mockResolvedValueOnce(undefined);
    await deleteTask("task-123");
    expect(mockApiFetch).toHaveBeenCalledWith("/tasks/task-123", { method: "DELETE" });
  });

  it("propagates errors from apiFetch", async () => {
    mockApiFetch.mockRejectedValueOnce(new Error("Not found"));
    await expect(deleteTask("bad-id")).rejects.toThrow("Not found");
  });
});

// ─── createTask ───────────────────────────────────────────────────────────────
describe("createTask", () => {
  beforeEach(() => vi.clearAllMocks());

  it("calls POST /workspaces/:id/tasks with title in body", async () => {
    mockApiFetch.mockResolvedValueOnce({
      id: "t1",
      title: "New task",
      status: "To Do",
      priority: "medium",
    });
    const result = await createTask("ws-1", "New task");
    expect(mockApiFetch).toHaveBeenCalledWith(
      "/workspaces/ws-1/tasks",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ title: "New task" }) }),
    );
    expect(result.title).toBe("New task");
    expect(result.status).toBe("todo");
    expect(result.priority).toBe("medium");
  });

  it("maps returned task to the front-end Task shape", async () => {
    mockApiFetch.mockResolvedValueOnce({
      id: "t2",
      title: "Another",
      status: "In Progress",
      priority: "high",
      task_key: "MM-XYZABC",
      assignee_name: "Alice",
    });
    const task = await createTask("ws-2", "Another");
    expect(task.id).toBe("t2");
    expect(task.status).toBe("in_progress");
    expect(task.taskKey).toBe("MM-XYZABC");
    expect(task.assignee?.name).toBe("Alice");
  });

  it("propagates errors", async () => {
    mockApiFetch.mockRejectedValueOnce(new Error("Conflict"));
    await expect(createTask("ws-x", "bad")).rejects.toThrow("Conflict");
  });
});
