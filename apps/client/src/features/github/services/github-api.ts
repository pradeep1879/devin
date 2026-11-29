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
  init: RequestInit = {},
): Promise<ApiResponse<T>> {
  const response = await fetch(`/api/github${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });

  const body = (await response.json().catch(() => null)) as {
    message?: string;
  } | null;
  if (!response.ok)
    throw new Error(body?.message ?? "GitHub integration request failed");
  return body as ApiResponse<T>;
}

export async function startGitHubInstallation(): Promise<string> {
  const result = await request<{ url: string }>("/install");
  return result.url;
}

export async function completeGitHubSetup(input: {
  installationId: number;
  setupAction: string;
  state: string;
}): Promise<void> {
  await request<{ message: string }>("/setup", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function refreshGitHubInstallation(
  installationId: number,
): Promise<void> {
  await request<{ message: string }>("/setup/update", {
    method: "POST",
    body: JSON.stringify({ installationId }),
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
