import { cleanupExpiredSandbox } from "../../background/resource-cleanup.ts";
import type { NextFunction, Request, Response } from "express";

import { ApiError } from "../../shared/errors/application-error.ts";
import { acquireWorkspaceWriteLease } from "../workspaces/workspace-lease.service.ts";
import { restoreWorkspaceIntoSandbox } from "./sandbox-restore.service.ts";
import { exportSandboxCheckpoint } from "./sandbox-checkpoint.service.ts";
import { stopExecutionSandbox } from "./sandbox-lifecycle.service.ts";



export async function prepareExecutionSandboxController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const executionId = request.params.executionId;
    const workerId: unknown = request.body?.workerId;
    const leaseToken: unknown = request.body?.leaseToken;

    if (
      typeof executionId !== "string" ||
      typeof workerId !== "string" ||
      typeof leaseToken !== "string"
    ) {
      throw new ApiError(
        400,
        "Execution ID, worker ID, and lease token are required",
      );
    }

    const claim = { executionId, workerId, leaseToken };

    // reserve write access before opening the sandbox.
    const grant = await acquireWorkspaceWriteLease(claim);
    if (!grant.acquired) {
      response.status(200).json({
        success: true,
        data: { prepared: false, reason: grant.reason },
      });
      return;
    }

    const { workspaceLeaseToken } = grant;
    const sandbox = await restoreWorkspaceIntoSandbox({
      ...claim,
      workspaceLeaseToken,
    });

    // the worker uses this session and token for checkpoint and stop.
    response.status(200).json({
      success: true,
      data: {
        prepared: true,
        sandboxSessionId: sandbox.sandboxSessionId,
        providerSandboxId: sandbox.providerSandboxId,
        workingDirectory: sandbox.workingDirectory,
        workspaceLeaseToken,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function exportSandboxCheckpointController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const executionId = request.params.executionId;
    const workerId: unknown = request.body?.workerId;
    const leaseToken: unknown = request.body?.leaseToken;
    const workspaceLeaseToken: unknown = request.body?.workspaceLeaseToken;
    const sandboxSessionId: unknown = request.body?.sandboxSessionId;

    if (
      typeof executionId !== "string" ||
      typeof workerId !== "string" ||
      typeof leaseToken !== "string" ||
      typeof workspaceLeaseToken !== "string" ||
      typeof sandboxSessionId !== "string"
    ) {
      throw new ApiError(
        400,
        "Execution ID, worker ID, lease tokens, and sandbox session ID are required",
      );
    }

    // the service checks both leases before saving this session.
    const result = await exportSandboxCheckpoint({
      executionId,
      workerId,
      leaseToken,
      workspaceLeaseToken,
      sandboxSessionId,
    });

    // pass the result through so the worker can decide when to stop.
    response.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function stopExecutionSandboxController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const executionId = request.params.executionId;
    const workerId = request.body.workerId;
    const leaseToken: unknown = request.body?.leaseToken;
    const workspaceLeaseToken: unknown = request.body?.workspaceLeaseToken;
    const sandboxSessionId: unknown = request.body?.sandboxSessionId;

    if (
      typeof executionId !== "string" ||
      typeof workerId !== "string" ||
      typeof leaseToken !== "string" ||
      typeof workspaceLeaseToken !== "string" ||
      typeof sandboxSessionId !== "string"
    ) {
      throw new ApiError(
        400,
        "Execution ID, worker ID, lease tokens, and sandbox session ID are required",
      );
    }

    const result = await stopExecutionSandbox({
      executionId,
      workerId,
      leaseToken,
      workspaceLeaseToken,
      sandboxSessionId,
    });

    response.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}


export async function cleanupExpiredSandboxController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  response.once("close", cancel);
  try {
    const executionId = request.params.executionId;
    const workspaceId: unknown = request.body?.workspaceId;
    if (typeof executionId !== "string" || typeof workspaceId !== "string") {
      throw new ApiError(400, "Execution ID and workspace ID are required");
    }

    const cleaned = await cleanupExpiredSandbox({
      executionId,
      workspaceId,
      signal: controller.signal,
    });
    response.status(200).json({ success: true, data: cleaned });
  } catch (error) {
    next(error);
  } finally {
    response.off("close", cancel);
  }
}
