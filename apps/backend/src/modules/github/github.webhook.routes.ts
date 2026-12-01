import { Router } from "express";
import express from "express";
import { requireAuth } from "../../http/middleware/require-user.ts";
import {
  getGitHubInstallationsController,
  getGitHubRepositoriesController,
  githubSetupCallbackController,
  handleGitHubWebhook,
  installGitHubAppController,
  redirectGitHubSetupCallbackController,
  refreshGitHubInstallationController,
} from "./github.webhook.controller.ts";

export const githubWebhookRouter = Router();

// The route-local raw parser must run before the app's global JSON parser.
githubWebhookRouter.post(
  "/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  handleGitHubWebhook,
);

githubWebhookRouter.get("/install", requireAuth, installGitHubAppController);
githubWebhookRouter.get("/setup", redirectGitHubSetupCallbackController);
githubWebhookRouter.post(
  "/setup",
  express.json({ limit: "16kb" }),
  githubSetupCallbackController,
);
githubWebhookRouter.post(
  "/setup/update",
  requireAuth,
  express.json({ limit: "16kb" }),
  refreshGitHubInstallationController,
);
githubWebhookRouter.get(
  "/installations",
  requireAuth,
  getGitHubInstallationsController,
);
githubWebhookRouter.get(
  "/repositories",
  requireAuth,
  getGitHubRepositoriesController,
);
