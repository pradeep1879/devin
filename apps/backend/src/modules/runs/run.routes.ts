import { Router } from "express";
import { requireAuth } from "../../http/middleware/require-user.ts";
import { getRunController } from "./run.controller.ts";

export const runRouter = Router();
runRouter.get("/:runId", requireAuth, getRunController);
