import { prisma } from "../../lib/prisma.ts";

export async function findOwnedRepository(userId: string, repositoryId: bigint) {
  return prisma.githubRepository.findFirst({
    where: { repositoryId, installation: { userId } },
  });
}

export async function createProject(input: {
  name: string;
  source: "GITHUB";
  userId: string;
  githubRepositoryId: string;
  githubBranch: string;
}) {
  return prisma.project.create({ data: input, include: { githubRepository: true } });
}

export async function listUserProjects(userId: string) {
  return prisma.project.findMany({
    where: { userId },
    include: { githubRepository: true, uploads: { include: { files: true } } },
    orderBy: { updatedAt: "desc" },
  });
}

export async function findUserProject(userId: string, projectId: string) {
  return prisma.project.findFirst({
    where: { id: projectId, userId },
    include: { githubRepository: true, uploads: { include: { files: true } } },
  });
}
