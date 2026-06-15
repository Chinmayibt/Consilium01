import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  approveStagingItem,
  getStagingQueue,
  rejectStagingItem,
  triggerReflect,
} from "../services/hindsight";

export function useStagingQueue(workspaceId: string) {
  return useQuery({
    queryKey: ["hindsight-staging", workspaceId],
    queryFn: () => getStagingQueue(workspaceId),
    refetchInterval: 30_000,
  });
}

export function useApproveStaging(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (stagingId: string) => approveStagingItem(workspaceId, stagingId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hindsight-staging", workspaceId] });
      qc.invalidateQueries({ queryKey: ["tasks", workspaceId] });
    },
  });
}

export function useRejectStaging(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ stagingId, reason }: { stagingId: string; reason?: string }) =>
      rejectStagingItem(workspaceId, stagingId, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hindsight-staging", workspaceId] });
      qc.invalidateQueries({ queryKey: ["tasks", workspaceId] });
    },
  });
}

export function useTriggerReflect(workspaceId: string) {
  return useMutation({
    mutationFn: () => triggerReflect(workspaceId),
  });
}
