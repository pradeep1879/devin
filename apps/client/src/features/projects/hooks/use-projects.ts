import { useQuery } from "@tanstack/react-query";
import { getProjects } from "../services/projects-api";
import { projectQueryKeys } from "../queries/project-query-keys";

export function useProjects() {
  return useQuery({
    queryKey: projectQueryKeys.lists(),
    queryFn: getProjects,
  });
}

import { getProject } from "../services/projects-api";
export function useProject(id: string) {
  return useQuery({
    queryKey: projectQueryKeys.detail(id),
    queryFn: ({ signal }) => getProject(id, signal),
  });
}
