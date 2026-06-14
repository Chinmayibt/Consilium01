import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as taskApi from "../services/tasks";

export function useTasks(workspaceId: string) {
  return useQuery({
    queryKey: ["tasks", workspaceId],
    queryFn: () => taskApi.listTasks(workspaceId),
    enabled: !!workspaceId,
  });
}

export function useMoveTask(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: import("../../types").TaskStatus }) =>
      taskApi.moveTask(taskId, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks", workspaceId] }),
  });
}

export function useExtractTasks(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => taskApi.extractTasks(workspaceId),
    onSuccess: () => {
      setTimeout(() => qc.invalidateQueries({ queryKey: ["tasks", workspaceId] }), 2000);
    },
  });
}
