import { apiFetch } from "../client";
import { mapTask, mapTaskStatusToApi } from "../mappers";
import type { Task, TaskStatus } from "../../types";

export async function listTasks(workspaceId: string): Promise<Task[]> {
  const data = await apiFetch<Record<string, unknown>[]>(`/workspaces/${workspaceId}/tasks`);
  return data.map((t) => mapTask(t));
}

export async function moveTask(taskId: string, status: TaskStatus): Promise<Task> {
  const data = await apiFetch<Record<string, unknown>>(`/tasks/${taskId}/move`, {
    method: "POST",
    body: JSON.stringify({ status: mapTaskStatusToApi(status) }),
  });
  return mapTask(data);
}

export async function extractTasks(workspaceId: string): Promise<{ job_id: string; message: string }> {
  return apiFetch(`/workspaces/${workspaceId}/tasks/extract`, { method: "POST" });
}

export async function createTask(workspaceId: string, title: string): Promise<Task> {
  const data = await apiFetch<Record<string, unknown>>(`/workspaces/${workspaceId}/tasks`, {
    method: "POST",
    body: JSON.stringify({ title }),
  });
  return mapTask(data);
}
