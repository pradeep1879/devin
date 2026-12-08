import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../../shared/errors/application-error.ts";
import { pauseExecutionForApproval } from "./execution-approval.service.ts";

export async function pauseExecutionForApprovalController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const body: unknown = request.body;
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new ApiError(400, "Invalid approval pause request");
    }

    // the url wins if the body also includes an execution id.
    const result = await pauseExecutionForApproval({
      ...body,
      executionId: request.params.executionId,
    });

    response.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}
