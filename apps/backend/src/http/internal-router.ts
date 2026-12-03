import { Router } from "express";

import { requireWorker } from "../modules/agent-run/execution.middleware.ts";
import { runInternalRouter } from "../modules/runs/run.internal-routes.ts";

export const internalRouter = Router();

// Put the auth check here so every execution endpoint goes through it.
internalRouter.use("/executions", requireWorker, runInternalRouter);
