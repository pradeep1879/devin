import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";

export interface InstallationRepository {
  id: number;
  name: string;
  owner: string;
  cloneUrl: string;
  defaultBranch: string | null;
  visibility: "public" | "private" | "internal";
}

export class GitHubConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitHubConfigurationError";
  }
}

export class InvalidInstallationIdError extends Error {
  constructor() {
    super("installationId must be a positive integer");
    this.name = "InvalidInstallationIdError";
  }
}

export function getGitHubAppConfig() {
  const appId = process.env.GITHUB_APP_ID?.trim();
  const rawPrivateKey = process.env.GITHUB_PRIVATE_KEY?.trim();
  const appSlug = process.env.GITHUB_APP_SLUG?.trim();

  if (!appId || !rawPrivateKey || !appSlug) {
    throw new GitHubConfigurationError(
      "GitHub App configuration is incomplete",
    );
  }
  if (!/^\d+$/.test(appId)) {
    throw new GitHubConfigurationError("GITHUB_APP_ID must be numeric");
  }

  return {
    appId,
    appSlug,
    privateKey: rawPrivateKey.replace(/\\n/g, "\n"),
  };
}

function validateInstallationId(installationId: number) {
  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new InvalidInstallationIdError();
  }
}

export async function generateInstallationToken(installationId: number) {
  validateInstallationId(installationId);
  const { appId, privateKey } = getGitHubAppConfig();
  try {
    const authentication = await createAppAuth({ appId, privateKey })({
      type: "installation",
      installationId,
    });
    return { token: authentication.token, expiresAt: authentication.expiresAt };
  } catch (error) {
    throw error;
  }
}

export async function getInstallationRepositories(
  installationId: number,
): Promise<InstallationRepository[]> {
  const { token } = await generateInstallationToken(installationId);
  const octokit = new Octokit({ auth: token });
  const repositories: Awaited<
    ReturnType<typeof octokit.request<"GET /installation/repositories">>
  >["data"]["repositories"] = [];
  let page = 1;
  let totalCount = Number.POSITIVE_INFINITY;
  while (repositories.length < totalCount) {
    const { data } = await octokit.request("GET /installation/repositories", {
      per_page: 100,
      page,
    });
    repositories.push(...data.repositories);
    totalCount = data.total_count;
    page += 1;
    if (data.repositories.length === 0) break;
  }

  return repositories.map((repo) => ({
    id: Number(repo.id),
    name: repo.name,
    owner: repo.owner.login,
    cloneUrl: repo.clone_url,
    defaultBranch: repo.default_branch,
    visibility: (repo.visibility ?? (repo.private ? "private" : "public")) as
      | "public"
      | "private"
      | "internal",
  }));
}
