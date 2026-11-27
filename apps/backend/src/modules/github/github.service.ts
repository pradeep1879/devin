import { githubConfig } from "../../config/github.ts";
import { logger } from "../../config/logger.ts";
import { createGitHubAppAuth, createOctokit } from "../../lib/octokit.ts";
import { BadRequestError, NotFoundError, AppError } from "../../utils/errors.ts";
import { associateInstallationToUser, deleteUserInstallation, findUserInstallation, findUserRepository, listUserInstallations, saveInstallationRepositories, InstallationOwnershipError } from "./github.repository.ts";
import { createSetupState, verifySetupState } from "./setup-state.ts";
import type { GitHubBranch, GitHubRepositoryInfo, InstallationSummary, VerifiedInstallation } from "./github.types.ts";

export { InstallationOwnershipError };

export class GitHubApiError extends AppError {
  constructor(readonly status?: number) {
    super(githubStatusCode(status), githubErrorMessage(status));
    this.name = "GitHubApiError";
  }
}

export function getGitHubStatus(error: unknown): number | undefined {
  if (error instanceof GitHubApiError) return error.status;
  if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
  const status = Number(error.status);
  const response = "response" in error && typeof error.response === "object" && error.response !== null
    ? error.response as { headers?: Record<string, string | number | undefined> }
    : undefined;
  if (status === 403 && String(response?.headers?.["x-ratelimit-remaining"]) === "0") return 429;
  return Number.isFinite(status) ? status : undefined;
}

function githubStatusCode(status: number | undefined) {
  if (status === 400) return 400;
  if (status === 401) return 401;
  if (status === 403) return 403;
  if (status === 404) return 404;
  if (status === 429) return 429;
  if (status === undefined) return 503;
  return 502;
}

function githubErrorMessage(status: number | undefined) {
  if (status === 400) return "Invalid GitHub installation ID";
  if (status === 401) return "GitHub API authentication failed";
  if (status === 403 || status === 429) return "GitHub denied the request or rate limit was reached";
  if (status === 404) return "GitHub installation or repository was not found";
  if (status === undefined) return "GitHub is temporarily unavailable";
  return "GitHub API request failed";
}

function toGitHubApiError(error: unknown): GitHubApiError {
  if (error instanceof GitHubApiError) return error;
  return new GitHubApiError(getGitHubStatus(error));
}

function installationIdValue(installationId: bigint): string {
  if (installationId <= 0n || installationId > 9_223_372_036_854_775_807n) throw new GitHubApiError(400);
  const value = installationId.toString();
  if (!Number.isSafeInteger(Number(value))) throw new GitHubApiError(400);
  return value;
}

export async function generateInstallationToken(installationId: bigint) {
  try {
    const id = installationIdValue(installationId);
    const result = await createGitHubAppAuth()({ type: "installation", installationId: id });
    logger.info({ installationId: id }, "GitHub installation token generated");
    return { token: result.token, expiresAt: result.expiresAt };
  } catch (error) {
    const githubError = toGitHubApiError(error);
    logger.warn({ status: githubError.status }, "GitHub installation authentication failed");
    throw githubError;
  }
}

export async function verifyInstallation(installationId: bigint): Promise<VerifiedInstallation> {
  try {
    const id = installationIdValue(installationId);
    const appToken = await createGitHubAppAuth()({ type: "app" });
    const octokit = createOctokit(appToken.token);
    const { data } = await octokit.request("GET /app/installations/{installation_id}", { installation_id: Number(id) });
    if (data.suspended_at) throw new GitHubApiError(403);
    if (!data.account) throw new GitHubApiError(404);
    logger.info({ installationId: data.id }, "GitHub installation verified");
    return {
      installationId: BigInt(data.id),
      accountId: BigInt(data.account.id),
      accountLogin: "login" in data.account ? data.account.login : data.account.slug,
      accountType: "type" in data.account ? (data.account.type ?? "User") : "Organization",
      repositorySelection: data.repository_selection,
    };
  } catch (error) {
    const githubError = toGitHubApiError(error);
    logger.warn({ status: githubError.status }, "GitHub installation verification failed");
    throw githubError;
  }
}

export function getInstallUrl(state: string) {
  return `https://github.com/apps/${githubConfig.appSlug}/installations/new?state=${encodeURIComponent(state)}`;
}

export function createInstallationFlow(userId: string) {
  const state = createSetupState(userId);
  return { state, url: getInstallUrl(state) };
}

export async function completeInstallationCallback(
  userId: string,
  installationId: bigint,
  setupAction: "install" | "update",
  state: string,
  cookieState: string | undefined,
): Promise<InstallationSummary> {
  if (!state || state !== cookieState || !verifySetupState(state, userId)) {
    throw new BadRequestError("GitHub setup callback is invalid or expired");
  }
  const installation = await verifyInstallation(installationId);
  await associateInstallationToUser(userId, installation);
  logger.info({ installationId: installationId.toString(), setupAction }, "GitHub installation linked");
  return toInstallationSummary(installation);
}

export async function getInstallations(userId: string): Promise<InstallationSummary[]> {
  const installations = await listUserInstallations(userId);
  return installations.map((installation) => ({
    installationId: installation.installationId.toString(),
    accountId: installation.accountId.toString(),
    accountLogin: installation.accountLogin,
    accountType: installation.accountType,
    repositorySelection: installation.repositorySelection,
    createdAt: installation.createdAt,
  }));
}

export async function disconnectInstallation(userId: string, installationId: bigint) {
  const result = await deleteUserInstallation(userId, installationId);
  if (result.count === 0) throw new NotFoundError("Installation not found");
}

export async function listInstallationRepositories(userId: string, installationId: bigint): Promise<GitHubRepositoryInfo[]> {
  const installation = await findUserInstallation(userId, installationId);
  if (!installation) throw new NotFoundError("Installation not found");
  const { token } = await generateInstallationToken(installation.installationId);
  const repositories = await fetchInstallationRepositories(token);
  await saveInstallationRepositories(installation.id, repositories);
  return repositories;
}

export async function fetchInstallationRepositories(token: string): Promise<GitHubRepositoryInfo[]> {
  const octokit = createOctokit(token);
  const results: GitHubRepositoryInfo[] = [];
  try {
    for (let page = 1; ; page += 1) {
      const { data } = await octokit.request("GET /installation/repositories", { page, per_page: 100 });
      for (const repo of data.repositories) {
        results.push({
          id: String(repo.id),
          name: repo.name,
          owner: repo.owner.login,
          fullName: repo.full_name,
          cloneUrl: repo.clone_url,
          htmlUrl: repo.html_url,
          description: repo.description ?? null,
          language: repo.language ?? null,
          defaultBranch: repo.default_branch,
          visibility: repo.visibility ?? (repo.private ? "private" : "public"),
        });
      }
      if (data.repositories.length < 100) return results;
    }
  } catch (error) {
    throw toGitHubApiError(error);
  }
}

export async function listRepositoryBranches(userId: string, repositoryId: bigint): Promise<GitHubBranch[] | null> {
  const repository = await findUserRepository(userId, repositoryId);
  if (!repository) return null;
  const { token } = await generateInstallationToken(repository.installation.installationId);
  return fetchRepositoryBranches(token, repository.owner, repository.name);
}

export async function fetchRepositoryBranches(token: string, owner: string, name: string): Promise<GitHubBranch[]> {
  const octokit = createOctokit(token);
  const branches: GitHubBranch[] = [];
  try {
    for (let page = 1; ; page += 1) {
      const { data } = await octokit.request("GET /repos/{owner}/{repo}/branches", { owner, repo: name, page, per_page: 100 });
      branches.push(...data.map((branch) => ({ name: branch.name, commit: branch.commit.sha })));
      if (data.length < 100) return branches;
    }
  } catch (error) {
    throw toGitHubApiError(error);
  }
}

function toInstallationSummary(installation: VerifiedInstallation): InstallationSummary {
  return {
    installationId: installation.installationId.toString(),
    accountId: installation.accountId.toString(),
    accountLogin: installation.accountLogin,
    accountType: installation.accountType,
    repositorySelection: installation.repositorySelection,
  };
}
