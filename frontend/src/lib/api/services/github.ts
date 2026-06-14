import { apiFetch } from "../client";

export async function getGitHubStatus(workspaceId: string) {
  return apiFetch<{
    connected: boolean;
    repo?: string;
    webhook_url?: string;
    last_event?: string;
  }>(`/workspaces/${workspaceId}/github/status`);
}

export async function connectGitHub(workspaceId: string, repo: string, installationId?: string) {
  return apiFetch(`/workspaces/${workspaceId}/github/connect`, {
    method: "POST",
    body: JSON.stringify({ repo, installation_id: installationId ?? "local-dev" }),
  });
}

export async function disconnectGitHub(workspaceId: string) {
  return apiFetch(`/workspaces/${workspaceId}/github/disconnect`, { method: "DELETE" });
}
