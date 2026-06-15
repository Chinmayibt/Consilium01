import { apiFetch } from "../client";

export interface StagingItem {
  staging_id: string;
  content: string;
  network: string;
  confidence: number;
  provenance: Record<string, unknown>;
  temporal?: Record<string, unknown>;
  entities: Record<string, string>;
  task_id?: string;
  task_title?: string;
  task_evidence?: string;
  staged_at?: string;
}

export interface StagingQueueResponse {
  items: StagingItem[];
  total: number;
}

export async function getStagingQueue(workspaceId: string): Promise<StagingQueueResponse> {
  return apiFetch<StagingQueueResponse>(`/workspaces/${workspaceId}/hindsight/staging`);
}

export async function approveStagingItem(workspaceId: string, stagingId: string): Promise<StagingItem> {
  return apiFetch<StagingItem>(
    `/workspaces/${workspaceId}/hindsight/staging/${stagingId}/approve`,
    { method: "POST" },
  );
}

export async function rejectStagingItem(
  workspaceId: string,
  stagingId: string,
  reason = "",
): Promise<StagingItem> {
  return apiFetch<StagingItem>(
    `/workspaces/${workspaceId}/hindsight/staging/${stagingId}/reject`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
}

export async function triggerReflect(workspaceId: string): Promise<{
  workspace_id: string;
  observation_id?: string;
  opinion_ids: string[];
  experience_count: number;
  message: string;
}> {
  return apiFetch(`/workspaces/${workspaceId}/hindsight/reflect`, { method: "POST" });
}
