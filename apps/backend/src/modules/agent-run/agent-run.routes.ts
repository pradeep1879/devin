import { Router } from "express";

import { createAgentRunController } from "./agent-run.controller.ts";
import { requireAuth } from "../../middleware/auth.middleware.ts";

const agentRunRouter = Router();

agentRunRouter.post(
  "/projects/:projectId/runs",
  requireAuth,
  createAgentRunController,
);

export default agentRunRouter;