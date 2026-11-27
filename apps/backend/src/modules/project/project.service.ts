import { logger } from "../../config/logger.ts";
import { NotFoundError, BadRequestError } from "../../utils/errors.ts";
import { listRepositoryBranches } from "../github/github.service.ts";
import { createGitHubProjectSchema } from "./project.validation.ts";
import {
  createProject,
  findOwnedRepository,
  findUserProject,
  listUserProjects,
} from "./project.repository.ts";

export async function createGitHubProject(userId: string, input: unknown) {
  const parsed = createGitHubProjectSchema.safeParse(input);
  if (!parsed.success) throw new BadRequestError("Invalid project details");
  const repositoryId = BigInt(parsed.data.repositoryId);
  const branches = await listRepositoryBranches(userId, repositoryId);
  if (!branches) throw new NotFoundError("Repository not found");
  if (!branches.some((branch) => branch.name === parsed.data.branch)) {
    throw new BadRequestError("Branch is not available for this repository");
  }
  const repository = await findOwnedRepository(userId, repositoryId);
  if (!repository) throw new NotFoundError("Repository not found");
  const project = await createProject({
    name: parsed.data.name ?? repository.name,
    source: "GITHUB",
    userId,
    githubRepositoryId: repository.id,
    githubBranch: parsed.data.branch,
  });
  logger.info({ projectId: project.id, source: "GITHUB" }, "Project created");
  return {
    ...project,
    githubRepository:
      project.githubRepository && serializeRepository(project.githubRepository),
  };
}

export async function listUserProjectsForWorkspace(userId: string) {
  return (await listUserProjects(userId)).map(serializeProject);
}

export async function getUserProject(userId: string, projectId: string) {
  const project = await findUserProject(userId, projectId);
  return project ? serializeProject(project) : null;
}

export function serializeRepository<T extends { repositoryId: bigint }>(
  repository: T,
) {
  return { ...repository, repositoryId: repository.repositoryId.toString() };
}

type ProjectRecord = Awaited<ReturnType<typeof findUserProject>> & {};

function serializeProject(project: NonNullable<ProjectRecord>) {
  return {
    ...project,
    githubRepository:
      project.githubRepository && serializeRepository(project.githubRepository),
    uploads: project.uploads.map((upload) => ({
      ...upload,
      size: upload.size.toString(),
      files: upload.files.map((file) => ({
        ...file,
        size: file.size.toString(),
      })),
    })),
  };
}
