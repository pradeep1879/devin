import { Router } from "express";
import { requireAuth } from "../../http/middleware/require-user.ts";
import { approveRunController, getRunController } from "./run.controller.ts";

export const runRouter = Router();
runRouter.get("/:runId", requireAuth, getRunController);


runRouter.post("/:runId/approvals/:approvalId/decision",requireAuth,approveRunController);