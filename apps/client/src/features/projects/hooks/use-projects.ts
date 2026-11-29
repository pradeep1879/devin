import { useQuery } from "@tanstack/react-query";
import { getProjects } from "../services/projects-api";
import { projectQueryKeys } from "../queries/project-query-keys";

export function useProjects() {
  return useQuery({
    queryKey: projectQueryKeys.lists(),
    queryFn: getProjects,
  });
}
