import { apiClient } from "../../../lib/api-client";
import type { GitHubRepository } from "../../github/services/github-api";

export type CreateProjectInput = {
  name: string;
  description?: string;
  source: "GITHUB";
  githubRepositoryId: string;
  githubBranch?: string;
};

export type Project = {
  id: string;
  name: string;
  description: string | null;
  source: "GITHUB" | "UPLOAD";
  userId: string;
  githubRepositoryId: string | null;
  githubBranch: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProjectListItem = Project & {
  githubRepository: {
    id: string;
    name: string;
    owner: string;
    fullName: string;
    defaultBranch: string | null;
    htmlUrl: string;
  } | null;
};

type ApiEnvelope<T> = {
  success: boolean;
  message: string;
  data: T;
};

export function buildCreateProjectInput(
  repository: GitHubRepository,
  name: string,
  description: string,
): CreateProjectInput {
  const trimmedName = name.trim();
  const trimmedDescription = description.trim();

  return {
    name: trimmedName || repository.name,
    ...(trimmedDescription ? { description: trimmedDescription } : {}),
    source: "GITHUB",
    githubRepositoryId: repository.id,
    ...(repository.defaultBranch
      ? { githubBranch: repository.defaultBranch }
      : {}),
  };
}

export async function createProject(
  input: CreateProjectInput,
): Promise<Project> {
  const response = await apiClient.post<ApiEnvelope<Project>>(
    "/v1/projects",
    input,
  );
  return response.data.data;
}

export async function getProjects(): Promise<ProjectListItem[]> {
  const response = await apiClient.get<ApiEnvelope<ProjectListItem[]>>(
    "/v1/projects",
  );
  return response.data.data;
}
