import { Router } from "express";

import { createAgentRunController } from "./agent-run.controller.ts";
import { requireAuth } from "../../http/middleware/require-user.ts";

const agentRunRouter = Router();

agentRunRouter.post(
  "/projects/:projectId/runs",
  requireAuth,
  createAgentRunController,
);

export default agentRunRouter;
