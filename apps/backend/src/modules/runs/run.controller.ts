import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../../shared/errors/application-error.ts";
import { z } from "zod";
import { approveExecutionAndResume } from "../agent-run/execution-approval.service.ts";
import { getRun } from "./run.service.ts";
import { runIdSchema } from "./run.validation.ts";
import { issueRunStreamToken } from "./run-stream-token.service.ts";

const approvalDecisionSchema = z.object({
  decision: z.literal("approve"),
});



export async function getRunController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) throw new ApiError(401, "Authentication required");

    const runId = runIdSchema.safeParse(request.params.runId);
    if (!runId.success) throw new ApiError(400, "Invalid run ID");

    const run = await getRun(userId, runId.data);
    response
      .status(200)
      .json({ success: true, message: "Run fetched successfully", data: run });
  } catch (error) {
    next(error);
  }
}




export async function approveRunController(
  request: Request<{ runId: string; approvalId: string }, unknown, unknown>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId: unknown = response.locals.authSession?.user?.id;
    if (typeof userId !== "string" || !userId) {
      throw new ApiError(401, "Authentication required");
    }

    if (!approvalDecisionSchema.safeParse(request.body).success) {
      throw new ApiError(400, "Decision must be approve");
    }

    // take the user from the session and the approval ids from the url.
    const { runId, approvalId } = request.params;
    const result = await approveExecutionAndResume({ userId, runId, approvalId });

    response.status(result.replayed ? 200 : 202).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}


export async function issueRunStreamTokenController(
  request: Request<{ runId: string }>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = response.locals.authSession?.user?.id;
    if (!userId) {
      throw new ApiError(401, "Authentication required");
    }

    const runId = runIdSchema.safeParse(request.params.runId);
    if (!runId.success) {
      throw new ApiError(400, "Invalid run ID");
    }

    const token = await issueRunStreamToken(userId, runId.data);

    response
      .set("Cache-Control", "no-store")
      .status(200)
      .json({ success: true, data: { token } });
  } catch (error) {
    next(error);
  }
}