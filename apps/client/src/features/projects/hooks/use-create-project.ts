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
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: projectQueryKeys.all });
    },
  });
}
