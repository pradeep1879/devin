import type { Endpoints } from "@octokit/types";
import { ApiError } from "../../shared/errors/application-error.ts";
import { prisma } from "../../infra/database/client.ts";

export type GitHubInstallation =
  Endpoints["GET /app/installations/{installation_id}"]["response"]["data"];

export type GitHubRepository =
  Endpoints["GET /installation/repositories"]["response"]["data"]["repositories"][number];

type Database = typeof prisma;
type InstallationStatus = "ACTIVE" | "SUSPENDED" | "DELETED";

function requireSafeId(value: number | bigint, label: string): bigint {
  const safeMaximum = BigInt(Number.MAX_SAFE_INTEGER);
  const id =
    typeof value === "bigint"
      ? value
      : Number.isSafeInteger(value)
        ? BigInt(value)
        : 0n;
  if (id <= 0n || id > safeMaximum) {
    throw new ApiError(502, `GitHub returned an invalid ${label}`);
  }
  return id;
}

function accountFields(installation: GitHubInstallation) {
  const account = installation.account;
  if (!account)
    throw new ApiError(502, "GitHub installation account is missing");

  const login =
    "login" in account && typeof account.login === "string"
      ? account.login
      : "slug" in account && typeof account.slug === "string"
        ? account.slug
        : "name" in account && typeof account.name === "string"
          ? account.name
          : null;

  if (!login)
    throw new ApiError(502, "GitHub installation account name is missing");

  return {
    accountId: requireSafeId(account.id, "installation account ID"),
    accountLogin: login,
    accountType:
      "type" in account && typeof account.type === "string"
        ? account.type
        : "name" in account
          ? "Organization"
          : "User",
  };
}

function repositoryFields(repository: GitHubRepository) {
  const owner = repository.owner?.login ?? repository.full_name?.split("/")[0];
  const fullName =
    repository.full_name ?? (owner ? `${owner}/${repository.name}` : null);
  const htmlUrl = repository.html_url;
  const cloneUrl = repository.clone_url;

  if (!owner || !fullName || !htmlUrl || !cloneUrl) {
    throw new ApiError(502, "GitHub returned incomplete repository details");
  }

  return {
    repositoryId: requireSafeId(repository.id, "repository ID"),
    name: repository.name,
    owner,
    description: repository.description ?? null,
    language: repository.language ?? null,
    defaultBranch: repository.default_branch ?? null,
    fullName,
    cloneUrl,
    htmlUrl,
    isPrivate: repository.private ?? repository.visibility === "private",
    visibility:
      repository.visibility ?? (repository.private ? "private" : "public"),
    isAccessible: true,
  };
}

export async function saveGitHubInstallation(
  userId: string,
  installation: GitHubInstallation,
  repositories: GitHubRepository[],
  database: Database = prisma,
) {
  const installationId = requireSafeId(installation.id, "installation ID");
  const account = accountFields(installation);
  const htmlUrl =
    "html_url" in installation && typeof installation.html_url === "string"
      ? installation.html_url
      : null;

  return database.$transaction(async (tx) => {
    const existing = await tx.githubInstallation.findUnique({
      where: { installationId },
    });

    if (existing && existing.userId !== userId) {
      throw new ApiError(
        409,
        "GitHub installation already belongs to another user",
      );
    }

    const saved = await tx.githubInstallation.upsert({
      where: { installationId },
      update: {
        ...account,
        repositorySelection: installation.repository_selection,
        status: "ACTIVE",
        htmlUrl,
      },
      create: {
        installationId,
        ...account,
        repositorySelection: installation.repository_selection,
        status: "ACTIVE",
        htmlUrl,
        userId,
      },
    });

    // A concurrent callback cannot transfer an installation: upsert deliberately
    // never updates userId, and this post-upsert check rolls back if another user won.
    if (saved.userId !== userId) {
      throw new ApiError(
        409,
        "GitHub installation already belongs to another user",
      );
    }

    const uniqueRepositories = new Map<bigint, GitHubRepository>();
    for (const repository of repositories) {
      uniqueRepositories.set(
        requireSafeId(repository.id, "repository ID"),
        repository,
      );
    }

    const savedRepositoryIds: bigint[] = [];
    for (const repository of uniqueRepositories.values()) {
      const fields = repositoryFields(repository);
      savedRepositoryIds.push(fields.repositoryId);
      await tx.githubRepository.upsert({
        where: {
          repositoryId_githubInstallationId: {
            repositoryId: fields.repositoryId,
            githubInstallationId: saved.id,
          },
        },
        update: fields,
        create: { ...fields, githubInstallationId: saved.id },
      });
    }

    await tx.githubRepository.updateMany({
      where: {
        githubInstallationId: saved.id,
        ...(savedRepositoryIds.length
          ? { repositoryId: { notIn: savedRepositoryIds } }
          : {}),
      },
      data: { isAccessible: false },
    });

    return saved;
  });
}

export async function findGitHubInstallation(installationId: number) {
  return prisma.githubInstallation.findUnique({
    where: { installationId: BigInt(installationId) },
  });
}

export async function setGitHubInstallationStatus(
  installationId: number,
  status: InstallationStatus,
) {
  return prisma.$transaction(async (tx) => {
    const installation = await tx.githubInstallation.findUnique({
      where: { installationId: BigInt(installationId) },
    });
    if (!installation) return null;

    const updated = await tx.githubInstallation.update({
      where: { id: installation.id },
      data: { status },
    });

    if (status !== "ACTIVE") {
      await tx.githubRepository.updateMany({
        where: { githubInstallationId: installation.id },
        data: { isAccessible: false },
      });
    }

    return updated;
  });
}

export function serializeUserGitHubInstallation<
  T extends {
    accountId: bigint;
    installationId: bigint;
    repositories: unknown[];
  },
>(installation: T) {
  const { repositories, installationId, accountId, ...fields } = installation;
  return {
    ...fields,
    accountId: accountId.toString(),
    installationId: installationId.toString(),
    repositoryCount: repositories.length,
  };
}

export async function listUserGitHubInstallations(userId: string) {
  const installations = await prisma.githubInstallation.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    include: {
      repositories: {
        where: { isAccessible: true },
        select: { id: true },
      },
    },
  });

  return installations.map(serializeUserGitHubInstallation);
}

export type RepositoryFilters = {
  search?: string;
  visibility?: "public" | "private";
  owner?: string;
};

export async function listUserGitHubRepositories(
  userId: string,
  filters: RepositoryFilters = {},
) {
  const repositories = await prisma.githubRepository.findMany({
    where: {
      isAccessible: true,
      installation: { userId, status: "ACTIVE" },
      ...(filters.visibility ? { visibility: filters.visibility } : {}),
      ...(filters.owner
        ? { owner: { equals: filters.owner, mode: "insensitive" as const } }
        : {}),
      ...(filters.search
        ? {
            OR: [
              {
                name: {
                  contains: filters.search,
                  mode: "insensitive" as const,
                },
              },
              {
                fullName: {
                  contains: filters.search,
                  mode: "insensitive" as const,
                },
              },
              {
                owner: {
                  contains: filters.search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    },
    orderBy: [{ owner: "asc" }, { name: "asc" }],
    include: {
      installation: {
        select: {
          installationId: true,
          accountLogin: true,
          accountType: true,
          status: true,
          htmlUrl: true,
        },
      },
    },
  });

  return repositories.map(({ repositoryId, installation, ...repository }) => ({
    ...repository,
    repositoryId: repositoryId.toString(),
    installation: {
      ...installation,
      installationId: installation.installationId.toString(),
    },
  }));
}
