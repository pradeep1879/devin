import type { RequestHandler } from "express";
import { authenticatedUser } from "../../middleware/auth.middleware.ts";
import { NotFoundError } from "../../utils/errors.ts";
import { createGitHubProject, getUserProject, listUserProjectsForWorkspace } from "./project.service.ts";
import type { CreateGitHubProjectInput, ProjectIdParams } from "./project.types.ts";

export const listProjects: RequestHandler = async (req, res) => {
  const projects = await listUserProjectsForWorkspace(authenticatedUser(req).id);
  res.json({ projects });
};

export const getProject: RequestHandler = async (req, res) => {
  const { projectId } = validated<ProjectIdParams>(req);
  const project = await getUserProject(authenticatedUser(req).id, projectId);
  if (!project) throw new NotFoundError("Project not found");
  res.json({ project });
};

export const createProjectController: RequestHandler = async (req, res) => {
  const project = await createGitHubProject(authenticatedUser(req).id, validated<CreateGitHubProjectInput>(req));
  res.status(201).json({ project });
};

function validated<TValue>(req: Parameters<RequestHandler>[0]): TValue {
  return req.validated as TValue;
}
