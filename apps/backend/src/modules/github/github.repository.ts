import { prisma } from "../../lib/prisma.ts";
import { ConflictError } from "../../utils/errors.ts";
import type { GitHubRepositoryInfo, VerifiedInstallation } from "./github.types.ts";

export async function associateInstallationToUser(userId: string, installation: VerifiedInstallation) {
  try {
    return await prisma.githubInstallation.create({ data: { ...installation, userId } });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
  }

  const prior = await prisma.githubInstallation.findUnique({
    where: { installationId: installation.installationId },
  });
  if (!prior || prior.userId !== userId) throw new InstallationOwnershipError();
  return prisma.githubInstallation.update({
    where: { installationId: installation.installationId },
    data: {
      accountId: installation.accountId,
      accountLogin: installation.accountLogin,
      accountType: installation.accountType,
      repositorySelection: installation.repositorySelection,
    },
  });
}

export async function listUserInstallations(userId: string) {
  return prisma.githubInstallation.findMany({
    where: { userId },
    select: { installationId: true, accountId: true, accountLogin: true, accountType: true, repositorySelection: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
}

export async function deleteUserInstallation(userId: string, installationId: bigint) {
  return prisma.githubInstallation.deleteMany({ where: { installationId, userId } });
}

export async function findUserInstallation(userId: string, installationId: bigint) {
  return prisma.githubInstallation.findFirst({ where: { installationId, userId } });
}

export async function saveInstallationRepositories(installationDatabaseId: string, repositories: GitHubRepositoryInfo[]) {
  if (repositories.length === 0) return;
  await prisma.$transaction(repositories.map((repository) => {
    const data = {
      repositoryId: BigInt(repository.id),
      name: repository.name,
      owner: repository.owner,
      description: repository.description,
      language: repository.language,
      defaultBranch: repository.defaultBranch ?? "",
      fullName: repository.fullName,
      cloneUrl: repository.cloneUrl,
      htmlUrl: repository.htmlUrl,
      isPrivate: repository.visibility !== "public",
      visibility: repository.visibility,
      githubInstallationId: installationDatabaseId,
    };
    return prisma.githubRepository.upsert({
      where: { repositoryId: data.repositoryId },
      create: data,
      update: data,
    });
  }));
}

export async function findUserRepository(userId: string, repositoryId: bigint) {
  return prisma.githubRepository.findFirst({
    where: { repositoryId, installation: { userId } },
    include: { installation: true },
  });
}

export class InstallationOwnershipError extends ConflictError {
  constructor() {
    super("This GitHub installation is linked to another account");
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
