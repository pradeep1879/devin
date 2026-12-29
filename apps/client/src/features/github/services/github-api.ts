import { apiClient } from "@/lib/api-client";
export type GitHubInstallationStatus = "ACTIVE" | "SUSPENDED" | "DELETED";

export type GitHubInstallation = {
  id: string;
  installationId: string;
  accountId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  status: GitHubInstallationStatus;
  htmlUrl: string | null;
  repositoryCount: number;
};

export type GitHubRepository = {
  id: string;
  repositoryId: string;
  name: string;
  owner: string;
  description: string | null;
  language: string | null;
  defaultBranch: string | null;
  fullName: string;
  htmlUrl: string;
  isPrivate: boolean;
  visibility: string;
  installation: {
    installationId: string;
    accountLogin: string;
    accountType: string;
    status: GitHubInstallationStatus;
    htmlUrl: string | null;
  };
};

type ApiResponse<T> = { success: true } & T;

async function request<T>(
  path: string,
  init: { method?: "POST"; body?: unknown; signal?: AbortSignal } = {},
): Promise<ApiResponse<T>> {
  return (
    await apiClient.request<ApiResponse<T>>({
      url: "/github" + path,
      method: init.method,
      signal: init.signal,
      data: init.body,
    })
  ).data;
}

export async function startGitHubInstallation(): Promise<string> {
  const result = await request<{ url: string }>("/install");
  return result.url;
}

type GitHubSetupResponse =
  | {
      authorizationRequired: true;
      url: string;
    }
  | {
      authorizationRequired?: false;
    };

export async function completeGitHubSetup(input: {
  installationId: number;
  setupAction: string;
  state: string;
}): Promise<GitHubSetupResponse> {
  return request<GitHubSetupResponse>("/setup", {
    method: "POST",
    body: input,
  });
}

export async function refreshGitHubInstallation(
  installationId: number,
): Promise<void> {
  await request<{ message: string }>("/setup/update", {
    method: "POST",
    body: { installationId },
  });
}

export async function getGitHubInstallations(
  signal?: AbortSignal,
): Promise<GitHubInstallation[]> {
  const result = await request<{ installations: GitHubInstallation[] }>(
    "/installations",
    { signal },
  );
  return result.installations;
}

export async function getGitHubRepositories(
  filters: { search?: string; visibility?: "all" | "public" | "private" },
  signal?: AbortSignal,
): Promise<GitHubRepository[]> {
  const query = new URLSearchParams();
  if (filters.search?.trim()) query.set("search", filters.search.trim());
  if (filters.visibility && filters.visibility !== "all")
    query.set("visibility", filters.visibility);
  const suffix = query.size ? `?${query.toString()}` : "";
  const result = await request<{ repositories: GitHubRepository[] }>(
    `/repositories${suffix}`,
    { signal },
  );
  return result.repositories;
}
