import { Router } from "express";
import { requireAuth } from "../../middleware/auth.middleware.ts";
import { validate } from "../../middleware/validate.middleware.ts";
import { createGitHubProjectSchema } from "../project/project.validation.ts";
import {
  installationIdParamsSchema,
  installationIdQuerySchema,
  repositoryIdParamsSchema,
  setupCallbackSchema,
  setupQuerySchema,
} from "./github.validation.ts";
import {
  connectRepository,
  deleteInstallation,
  finishSetupJson,
  finishSetupRedirect,
  getInstallationStatus,
  listBranches,
  listInstallations,
  listRepositories,
  startInstallation,
} from "./github.controller.ts";

export const githubRouter = Router();

githubRouter.get("/install", requireAuth, startInstallation);
githubRouter.get("/setup", requireAuth, validate("query", setupQuerySchema, "GitHub setup callback is invalid"), finishSetupRedirect);
githubRouter.post("/callback", requireAuth, validate("body", setupCallbackSchema, "GitHub setup callback is invalid"), finishSetupJson);
githubRouter.get("/installations", requireAuth, listInstallations);
githubRouter.delete("/installations/:installationId", requireAuth, validate("params", installationIdParamsSchema, "Invalid installation ID"), deleteInstallation);
githubRouter.get("/repositories", requireAuth, validate("query", installationIdQuerySchema, "A valid installationId is required"), listRepositories);
githubRouter.get("/status", requireAuth, getInstallationStatus);
githubRouter.get("/repositories/:repositoryId/branches", requireAuth, validate("params", repositoryIdParamsSchema, "Invalid repository ID"), listBranches);
githubRouter.post("/connect", requireAuth, validate("body", createGitHubProjectSchema, "Invalid project details"), connectRepository);
