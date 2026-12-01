import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../../shared/errors/application-error.ts";
import { getRun } from "./run.service.ts";
import { runIdSchema } from "./run.validation.ts";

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
