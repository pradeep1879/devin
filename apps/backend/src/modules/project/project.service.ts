import { randomUUID } from "node:crypto";
import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import type {
  CreateProjectInput,
  UpdateProjectInput,
} from "./project.validation.ts";
import { importProjectRepository } from "../../infra/git/project-git.repository.ts";

export async function createProject(userId: string, input: CreateProjectInput) {
  const repository = await prisma.githubRepository.findFirst({
    where: {
      id: input.githubRepositoryId,
      isAccessible: true,
      installation: {
        userId,
        status: "ACTIVE",
      },
    },
    select: {
      id: true,
      cloneUrl: true,
      defaultBranch: true,
      installation: {
        select: { installationId: true },
      },
    },
  });

  if (!repository) {
    throw new ApiError(404, "GitHub repository not found or not accessible");
  }

  const githubBranch = input.githubBranch ?? repository.defaultBranch;

  if (!githubBranch) {
    throw new ApiError(400, "Select a GitHub branch to import");
  }

  // pick the id now so git and postgres use the same project id.
  const projectId = randomUUID();

  const { commitSha } = await importProjectRepository({
    projectId,
    cloneUrl: repository.cloneUrl,
    branch: githubBranch,
    installationId: repository.installation.installationId,
  });


  return prisma.project.create({
    data: {
      id: projectId,
      name: input.name,
      description: input.description,
      source: "GITHUB",
      userId,
      githubRepositoryId: repository.id,
      githubBranch,
      currentCommit: commitSha,
    },
  });
}

export async function getProjects(userId: string) {
  const projects = await prisma.project.findMany({
    where: {
      userId,
    },
    include: {
      githubRepository: {
        select: {
          id: true,
          name: true,
          cloneUrl: true,
          owner: true,
          fullName: true,
          description: true,
          language: true,
          defaultBranch: true,
          htmlUrl: true,
          isPrivate: true,
          isAccessible: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  return projects;
}

export async function getProjectById(userId: string, projectId: string) {
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
    include: {
      githubRepository: {
        select: {
          id: true,
          name: true,
          owner: true,
          fullName: true,
          description: true,
          language: true,
          defaultBranch: true,
          htmlUrl: true,
          cloneUrl: true,
          isPrivate: true,
          isAccessible: true,
        },
      },
      agentRuns: {
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });

  if (!project) {
    throw new Error("Project not found");
  }

  return project;
}

export async function updateProject(
  userId: string,
  projectId: string,
  input: UpdateProjectInput,
) {
  const existingProject = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
  });

  if (!existingProject) {
    throw new Error("Project not found");
  }

  if (input.githubBranch && existingProject.source !== "GITHUB") {
    throw new Error("Branch can only be updated for GitHub projects");
  }

  return prisma.project.update({
    where: {
      id: projectId,
    },
    data: input,
    include: {
      githubRepository: true,
    },
  });
}

export async function deleteProject(userId: string, projectId: string) {
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
  });

  if (!project) {
    throw new Error("Project not found");
  }

  await prisma.project.delete({
    where: {
      id: projectId,
    },
  });

  return project;
}
