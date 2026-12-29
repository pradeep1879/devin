import { apiClient as api } from "@/lib/api-client";
export type Project = {
  id: string;
  name: string;
  source: "GITHUB" | "EMPTY";
  githubRepositoryId: string | null;
  githubBranch: string | null;
  currentCommit: string | null;
  updatedAt: string;
};
export type CreateProjectInput = { name: string } | { repositoryId: string };
const path = "/v1/projects";
export async function createProject(input: CreateProjectInput) {
  return "name" in input
    ? (await api.post<Project>(path, { name: input.name.trim() })).data
    : (
        await api.post<Project>(path + "/import", {
          repositoryId: input.repositoryId,
        })
      ).data;
}
export async function getProjects({ signal }: { signal: AbortSignal }) {
  return (await api.get<Project[]>(path, { signal })).data;
}
export async function getProject(id: string, signal: AbortSignal) {
  return (await api.get<Project>(path + "/" + id, { signal })).data;
}
