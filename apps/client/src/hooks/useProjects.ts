import { useQuery } from "@tanstack/react-query";
import { api } from "../services/api/client";
import type { Project } from "../types/api";

export function useProjects() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: async () => (await api.get<{ projects: Project[] }>("/projects")).data.projects,
  });
}
