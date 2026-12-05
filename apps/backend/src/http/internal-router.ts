import { Router } from "express";

import { requireWorker } from "../modules/agent-run/execution.middleware.ts";
import { runInternalRouter } from "../modules/runs/run.internal-routes.ts";
import { exportSandboxCheckpointController, prepareExecutionSandboxController, stopExecutionSandboxController } from "../modules/sandbox/sandbox.internal-controller.ts";

export const internalRouter = Router();

// Put the auth check here so every execution endpoint goes through it.
internalRouter.use("/executions", requireWorker, runInternalRouter);

runInternalRouter.post("/:executionId/sandbox/prepare", prepareExecutionSandboxController);

runInternalRouter.post("/:executionId/sandbox/checkpoint", exportSandboxCheckpointController)
runInternalRouter.post("/:executionId/sandbox/stop", stopExecutionSandboxController)