import { prisma } from "@repo/db";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  cloneRepository,
  createGitBundle,
  initializeRepository,
  uploadBundle,
} from "./project.storage";

export class ProjectNotFoundError extends Error {}

export async function importGithubProject(
  userId: string,
  repositoryId: string
) {
  const repository = await prisma.githubRepository.findFirst({
    where: {
      id: repositoryId,
      isAccessible: true,
      installation: {
        userId,
        status: "ACTIVE",
      },
    },
    include: {
      installation: true,
    },
  });

  if (!repository) {
    throw new ProjectNotFoundError("Repository not found or inaccessible");
  }

  const projectId = randomUUID(); // we need the projectId before creating the database record to construct the S3 storage key.

  const tempDirectory = await mkdtemp( // creates a unique temporary directory.
    join(tmpdir(), "cloud-agent-")
  );

  const repositoryPath = join(tempDirectory, "repository");
  const bundlePath = join(tempDirectory, "project.bundle");

  try {
    const branchName = await cloneRepository(
      repository.cloneUrl,
      Number(repository.installation.installationId),
      repositoryPath
    );

    const commit = await createGitBundle(
      repositoryPath,
      bundlePath
    );

    const storageKey = await uploadBundle(
      bundlePath,
      `projects/${projectId}/base/${commit}.bundle`
    );

    const project = await prisma.project.create({
      data: {
        id: projectId,
        name: repository.name,
        source: "GITHUB",
        userId,
        githubRepositoryId: repository.id,
        githubBranch: branchName,
        currentCommit: commit,
        storageKey,
      },
    });

    return project;
  } finally {
    await rm(tempDirectory, {
      recursive: true,
      force: true,
    }).catch(console.error);
  }
}


export async function createEmptyProject(
  userId: string,
  name: string
) {
  const projectId = randomUUID();

  const tempDirectory = await mkdtemp(
    join(tmpdir(), "cloud-agent-")
  );

  const repositoryPath = join(
    tempDirectory,
    "repository"
  );

  const bundlePath = join(
    tempDirectory,
    "project.bundle"
  );

  try {
    await initializeRepository(repositoryPath);

    const commit = await createGitBundle(
      repositoryPath,
      bundlePath
    );

    const storageKey = await uploadBundle(
      bundlePath,
      `projects/${projectId}/base/${commit}.bundle`
    );

    return await prisma.project.create({
      data: {
        id: projectId,
        userId,
        name,
        source: "EMPTY",
        currentCommit: commit,
        storageKey,
      },
    });
  } finally {
    await rm(tempDirectory, {
      recursive: true,
      force: true,
    }).catch(console.error);
  }
}

export async function getUserProjects(userId: string) {
  return await prisma.project.findMany({
    where: {
      userId,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });
}

export async function getProjectById(
  userId: string,
  projectId: string
) {
  const project = await prisma.project.findUnique({
    where: {
      id: projectId,
      userId,
    },
  });

  if (!project) {
    throw new ProjectNotFoundError("Project not found");
  }

  return project;
}