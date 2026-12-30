import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createProject,
  type CreateProjectInput,
  type Project,
} from "../services/projects-api";
import { projectQueryKeys } from "../queries/project-query-keys";

export function useCreateProject() {
  const queryClient = useQueryClient();

  return useMutation<Project, Error, CreateProjectInput>({
    mutationFn: createProject,
    onSuccess: async (created) => {
      await queryClient.cancelQueries({ queryKey: projectQueryKeys.lists() });
      queryClient.setQueryData<Project[]>(
        projectQueryKeys.lists(),
        (list = []) => [created, ...list.filter((p) => p.id !== created.id)],
      );
      void queryClient.invalidateQueries({ queryKey: projectQueryKeys.all });
    },
  });
}
