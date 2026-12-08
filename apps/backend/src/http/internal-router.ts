import { Router } from "express";

import { requireWorker } from "../modules/agent-run/execution.middleware.ts";
import { pauseExecutionForApprovalController } from "../modules/agent-run/execution-approval.internal-controller.ts";
import {
  cleanupExpiredSandboxController,
  exportSandboxCheckpointController,
  prepareExecutionSandboxController,
  stopExecutionSandboxController,
} from "../modules/sandbox/sandbox.internal-controller.ts";

const executionRoutes = Router();
executionRoutes.post(
  "/:executionId/pause-for-approval",
  pauseExecutionForApprovalController,
);
executionRoutes.post(
  "/:executionId/sandbox/prepare",
  prepareExecutionSandboxController,
);
executionRoutes.post(
  "/:executionId/sandbox/checkpoint",
  exportSandboxCheckpointController,
);
executionRoutes.post(
  "/:executionId/sandbox/stop",
  stopExecutionSandboxController,
);
executionRoutes.post(
  "/:executionId/sandbox/cleanup-expired",
  cleanupExpiredSandboxController,
);

export const internalRouter = Router();
internalRouter.use("/executions", requireWorker, executionRoutes);
