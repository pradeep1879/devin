import { Router, type NextFunction, type Request, type Response } from "express";

import { claimAgentExecution, completeAgentExecution, failAgentExecution, renewExecutionLease } from "../agent-run/execution.service.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { loadExecutionContext } from "../agent-run/execution-context.service.ts";
import { pauseExecutionForApproval } from "../agent-run/execution-approval.service.ts";
import { appendAgentMessages } from "../agent-run/agent-memory.service.ts";

export const runInternalRouter = Router();

async function claimAgentExecutionController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    // the job ID comes through the URL. The worker sends its ID in the body.
    const executionId = request.params.executionId;
    const workerId: unknown = request.body?.workerId;

    if (typeof executionId !== "string" || typeof workerId !== "string") {
      throw new ApiError(400, "Execution ID and worker ID are required");
    }

    const result = await claimAgentExecution({ executionId, workerId });

    // the worker reads `claimed` to decide whether it can start the work.
    response.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

async function renewExecutionLeaseController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const executionId = request.params.executionId;
    const workerId: unknown = request.body?.workerId;
    const leaseToken: unknown = request.body?.leaseToken;

    // check the JSON types before passing them to the service.
    if( typeof executionId !== "string" || typeof workerId !== "string" || typeof leaseToken !== "string"){
      throw new ApiError(400, "Execution ID, worker ID, and lease token are required");
    }

    // keep the token as a string here. The service converts it to BigInt.
    const result = await renewExecutionLease({
      executionId,
      workerId,
      leaseToken,
    });

    // The worker checks `data.renewed` before it continues working.
    response.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

async function completeAgentExecutionController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const executionId = request.params.executionId;
    const workerId: unknown = request.body?.workerId;
    const leaseToken: unknown = request.body?.leaseToken;
    const reply: unknown = request.body?.reply;

    // check the incoming JSON types. The service validates their values.
    if( typeof executionId !== "string" || typeof workerId !== "string" || typeof leaseToken !== "string" || typeof reply !== "string"){
      throw new ApiError(400, "Execution ID, worker ID, lease token, and reply are required");
    }

    // the service saves the reply and run status in one transaction.
    const result = await completeAgentExecution({
      executionId,
      workerId,
      leaseToken,
      reply,
    });

    // Return the saved message ID even if this request was a retry.
    response.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

async function failAgentExecutionController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const executionId = request.params.executionId;
    const workerId: unknown = request.body?.workerId;
    const leaseToken: unknown = request.body?.leaseToken;
    const errorCode: unknown = request.body?.errorCode;

    // Keep the lease token as a string until the service validates it.
    if( typeof executionId !== "string" || typeof workerId !== "string" || typeof leaseToken !== "string"){
      throw new ApiError(400, "Execution ID, worker ID, and lease token are required");
    }

    // The backend turns a known code into an error the UI can show.
    if( errorCode !== "EXECUTION_FAILED" && errorCode !== "EXECUTION_TIMEOUT"){
      throw new ApiError(400, "Invalid execution failure code");
    }

    const result = await failAgentExecution({
      executionId,
      workerId,
      leaseToken,
      errorCode,
    });

    // the worker checks this result to confirm the failure was saved.
    response.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

async function loadExecutionContextController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const executionId = request.params.executionId;
    const workerId: unknown = request.body?.workerId;
    const leaseToken: unknown = request.body?.leaseToken;

    // keep the token as a string. the service converts it to bigint.
    if (
      typeof executionId !== "string" ||
      typeof workerId !== "string" ||
      typeof leaseToken !== "string"
    ) {
      throw new ApiError(400, "Execution ID, worker ID, and lease token are required");
    }

    const context = await loadExecutionContext({
      executionId,
      workerId,
      leaseToken,
    });

    // keep private chat history out of caches.
    response
      .set("Cache-Control", "no-store")
      .status(200)
      .json({ success: true, data: context });
  } catch (error) {
    next(error);
  }
}

async function pauseExecutionForApprovalController(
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

async function appendAgentMessagesController(
  request: Request<{ executionId: string }, unknown, unknown>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const body = request.body;
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new ApiError(400, "Invalid agent message batch");
    }

    // use the id from the route even if the body also sends one.
    const result = await appendAgentMessages({
      ...body,
      executionId: request.params.executionId,
    });

    response
      .set("Cache-Control", "no-store")
      .status(200)
      .json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}




runInternalRouter.post("/:executionId/messages", appendAgentMessagesController);

runInternalRouter.post("/:executionId/pause-for-approval", pauseExecutionForApprovalController,);

runInternalRouter.post("/:executionId/context", loadExecutionContextController);

runInternalRouter.post("/:executionId/claim", claimAgentExecutionController);

runInternalRouter.post("/:executionId/heartbeat", renewExecutionLeaseController);

runInternalRouter.post("/:executionId/complete", completeAgentExecutionController);

runInternalRouter.post("/:executionId/fail", failAgentExecutionController);


