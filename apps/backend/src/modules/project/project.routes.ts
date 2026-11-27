import { Router } from "express";
import { requireAuth } from "../../middleware/auth.middleware.ts";
import { validate } from "../../middleware/validate.middleware.ts";
import { createGitHubProjectSchema, projectIdParamsSchema } from "./project.validation.ts";
import { createProjectController, getProject, listProjects } from "./project.controller.ts";

export const projectRouter = Router();

projectRouter.use(requireAuth);
projectRouter.get("/", listProjects);
projectRouter.get("/:projectId", validate("params", projectIdParamsSchema, "Invalid project ID"), getProject);
projectRouter.post("/", validate("body", createGitHubProjectSchema, "Invalid project details"), createProjectController);
