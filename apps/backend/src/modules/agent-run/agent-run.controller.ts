import type { Request, Response, NextFunction } from "express";
import { ApiError } from "../../shared/errors/application-error.ts";
import { projectIdSchema } from "../conversations/conversation.validation.ts";
import { createAgentRun } from "./agent-run.service.ts";
import { createAgentRunSchema } from "./agent-run.validation.ts";

export async function createAgentRunController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) {
      throw new ApiError(401, "Authentication required");
    }

    const projectId = projectIdSchema.safeParse(request.params.projectId);
    if (!projectId.success) {
      throw new ApiError(400, "Invalid project ID");
    }

    const input = createAgentRunSchema.safeParse(request.body);
    if (!input.success) {
      throw new ApiError(
        400,
        input.error.issues[0]?.message ?? "Invalid run details",
      );
    }

    const { run, replayed } = await createAgentRun(userId, projectId.data, input.data);

    response.status(replayed ? 200 : 201).json({
      success: true,
      data: run,
    });
  } catch (error) {
    next(error);
  }
}
