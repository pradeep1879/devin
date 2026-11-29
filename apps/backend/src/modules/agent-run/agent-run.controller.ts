import type { Request, Response, NextFunction } from "express";
import { createAgentRun } from "./agent-run.service.ts";
import { createAgentRunSchema } from "./agent-run.validation.ts";

export async function createAgentRunController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const { projectId } = request.params;
    const userId = response.locals.authSession?.user.id;
    if (!userId) {
      throw new Error("Authenticated user not found");
    }
    if (!projectId || typeof projectId != "string") {
      throw new Error("ProjectId is not valid");
    }

    const input = createAgentRunSchema.parse(request.body);

    const agentRun = await createAgentRun(userId!, projectId, input);

    response.status(201).json({
      success: true,
      data: agentRun,
    });
  } catch (error) {
    next(error);
  }
}