import { randomBytes } from "node:crypto";
import { githubApp, getInstallationOctokit } from "../../infra/github/github-client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { redis } from "../../infra/redis/connection.ts";
import { env } from "../../config/env.ts";
import {
  findGitHubInstallation,
  saveGitHubInstallation,
  setGitHubInstallationStatus,
  type GitHubInstallation,
  type GitHubRepository,
} from "./github.installation.repository.ts";

const INSTALLATION_STATE_TTL_SECONDS = 10 * 60;
const INSTALLATION_STATE_PREFIX = "github:installation:state:";

type StateStore = {
  set(key: string, value: string, options: { ex: number }): Promise<unknown>;
  getdel<T = unknown>(key: string): Promise<T | null>;
};

export type GitHubSetupAction = "install" | "update";

export function isValidInstallationState(state: string): boolean {
  return /^[a-f\d]{64}$/i.test(state);
}

export async function createInstallationState(
  userId: string,
  dependencies: {
    stateStore?: StateStore;
    createToken?: () => string;
  } = {},
): Promise<{ state: string; installationUrl: string }> {
  const stateStore = dependencies.stateStore ?? redis;
  const state = dependencies.createToken?.() ?? randomBytes(32).toString("hex");

  if (!isValidInstallationState(state)) {
    throw new Error("Installation state generator returned an invalid token");
  }

  await stateStore.set(`${INSTALLATION_STATE_PREFIX}${state}`, userId, {
    ex: INSTALLATION_STATE_TTL_SECONDS,
  });

  return {
    state,
    installationUrl: `https://github.com/apps/${env.githubAppSlug}/installations/new?state=${encodeURIComponent(state)}`,
  };
}

export async function consumeInstallationState(
  state: string,
  stateStore: StateStore = redis,
): Promise<string | null> {
  if (!isValidInstallationState(state)) return null;
  return stateStore.getdel<string>(`${INSTALLATION_STATE_PREFIX}${state}`);
}

function githubApiError(error: unknown): ApiError {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number(error.status)
      : undefined;
  if (status === 404)
    return new ApiError(404, "GitHub installation was not found");
  if (status === 403)
    return new ApiError(
      403,
      "GitHub App lacks permission to access this installation",
    );
  return new ApiError(502, "Could not retrieve installation data from GitHub");
}

export async function fetchInstallationDetails(
  installationId: number,
): Promise<GitHubInstallation> {
  try {
    const { data } = await githubApp.octokit.request(
      "GET /app/installations/{installation_id}",
      { installation_id: installationId },
    );
    return data;
  } catch (error) {
    throw githubApiError(error);
  }
}

export async function fetchInstallationRepositories(
  installationId: number,
  dependencies: {
    getClient?: typeof getInstallationOctokit;
  } = {},
): Promise<GitHubRepository[]> {
  try {
    const getClient = dependencies.getClient ?? getInstallationOctokit;
    const octokit = await getClient(installationId);
    const repositories: GitHubRepository[] = [];

    for await (const page of octokit.paginate.iterator(
      "GET /installation/repositories",
      { per_page: 100 },
    )) {
      // Octokit's pagination plugin normalizes this endpoint's
      // `{ repositories, total_count }` response into an array in `data`.
      repositories.push(...page.data);
    }

    return repositories;
  } catch (error) {
    throw githubApiError(error);
  }
}

export async function completeGitHubInstallation(
  installationId: number,
  setupAction: GitHubSetupAction,
  state: string,
  dependencies: {
    consumeState?: (value: string) => Promise<string | null>;
    getInstallation?: (id: number) => Promise<GitHubInstallation>;
    getRepositories?: (id: number) => Promise<GitHubRepository[]>;
    persistInstallation?: (
      userId: string,
      installation: GitHubInstallation,
      repositories: GitHubRepository[],
    ) => Promise<{ installationId: bigint; userId: string }>;
  } = {},
) {
  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new ApiError(400, "Invalid GitHub installation ID");
  }
  if (setupAction !== "install" && setupAction !== "update") {
    throw new ApiError(400, "Unsupported GitHub setup action");
  }
  if (!isValidInstallationState(state)) {
    throw new ApiError(400, "Invalid or expired GitHub installation state");
  }

  const consumeState = dependencies.consumeState ?? consumeInstallationState;
  const userId = await consumeState(state);
  if (!userId)
    throw new ApiError(400, "Invalid or expired GitHub installation state");

  const getInstallation =
    dependencies.getInstallation ?? fetchInstallationDetails;
  const getRepositories =
    dependencies.getRepositories ?? fetchInstallationRepositories;
  const persistInstallation =
    dependencies.persistInstallation ?? saveGitHubInstallation;
  const [installation, repositories] = await Promise.all([
    getInstallation(installationId),
    getRepositories(installationId),
  ]);

  if (installation.id !== installationId) {
    throw new ApiError(502, "GitHub returned a different installation");
  }

  const saved = await persistInstallation(userId, installation, repositories);
  if (saved.userId !== userId) {
    throw new ApiError(
      409,
      "GitHub installation already belongs to another user",
    );
  }

  return {
    installationId: saved.installationId.toString(),
    repositoryCount: repositories.length,
    setupAction,
  };
}

export async function refreshUserGitHubInstallation(
  userId: string,
  installationId: number,
  dependencies: {
    findInstallation?: typeof findGitHubInstallation;
    getInstallation?: typeof fetchInstallationDetails;
    getRepositories?: typeof fetchInstallationRepositories;
    persistInstallation?: (
      userId: string,
      installation: GitHubInstallation,
      repositories: GitHubRepository[],
    ) => Promise<{ installationId: bigint; userId: string }>;
  } = {},
) {
  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new ApiError(400, "Invalid GitHub installation ID");
  }

  const findInstallation =
    dependencies.findInstallation ?? findGitHubInstallation;
  const existing = await findInstallation(installationId);
  if (!existing || existing.userId !== userId) {
    throw new ApiError(404, "GitHub installation was not found");
  }
  if (existing.status !== "ACTIVE") {
    throw new ApiError(409, "GitHub installation is not active");
  }

  const getInstallation =
    dependencies.getInstallation ?? fetchInstallationDetails;
  const getRepositories =
    dependencies.getRepositories ?? fetchInstallationRepositories;
  const [installation, repositories] = await Promise.all([
    getInstallation(installationId),
    getRepositories(installationId),
  ]);
  if (
    installation.id !== installationId ||
    !installation.account ||
    BigInt(installation.account.id) !== existing.accountId
  ) {
    throw new ApiError(
      409,
      "GitHub installation ownership could not be verified",
    );
  }

  const persistInstallation =
    dependencies.persistInstallation ?? saveGitHubInstallation;
  const saved = await persistInstallation(userId, installation, repositories);
  return {
    installationId: saved.installationId.toString(),
    repositoryCount: repositories.length,
  };
}

export async function synchronizeKnownInstallation(
  installationId: number,
  expectedAccountId?: number,
  allowSuspended = false,
) {
  const existing = await findGitHubInstallation(installationId);
  if (!existing) {
    console.info("Ignoring GitHub event for an unlinked installation", {
      installationId,
    });
    return { synchronized: false, reason: "unknown_installation" as const };
  }
  if (existing.status === "DELETED") {
    console.info("Ignoring GitHub sync for a deleted installation", {
      installationId,
    });
    return { synchronized: false, reason: "deleted_installation" as const };
  }
  if (existing.status === "SUSPENDED" && !allowSuspended) {
    console.info("Ignoring GitHub sync while installation is suspended", {
      installationId,
    });
    return { synchronized: false, reason: "suspended_installation" as const };
  }
  if (expectedAccountId && BigInt(expectedAccountId) !== existing.accountId) {
    console.warn(
      "Ignoring GitHub sync after webhook account ownership mismatch",
      { installationId },
    );
    return { synchronized: false, reason: "ownership_mismatch" as const };
  }

  const [installation, repositories] = await Promise.all([
    fetchInstallationDetails(installationId),
    fetchInstallationRepositories(installationId),
  ]);
  if (
    !installation.account ||
    BigInt(installation.account.id) !== existing.accountId
  ) {
    console.warn("Ignoring GitHub sync after installation ownership mismatch", {
      installationId,
    });
    return { synchronized: false, reason: "ownership_mismatch" as const };
  }

  const saved = await saveGitHubInstallation(
    existing.userId,
    installation,
    repositories,
  );
  return {
    synchronized: true,
    installationId: saved.installationId.toString(),
    repositoryCount: repositories.length,
  };
}

export async function updateKnownInstallationStatus(
  installationId: number,
  status: "SUSPENDED" | "DELETED",
  expectedAccountId?: number,
) {
  const installation = await findGitHubInstallation(installationId);
  if (!installation) {
    console.info("Ignoring GitHub status event for an unlinked installation", {
      installationId,
      status,
    });
    return false;
  }
  if (
    expectedAccountId &&
    BigInt(expectedAccountId) !== installation.accountId
  ) {
    console.warn(
      "Ignoring GitHub status event after webhook account ownership mismatch",
      {
        installationId,
        status,
      },
    );
    return false;
  }

  const updated = await setGitHubInstallationStatus(installationId, status);
  return Boolean(updated);
}
  