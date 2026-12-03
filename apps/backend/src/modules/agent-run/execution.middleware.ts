import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

import { env } from "../../config/env.ts";
import { ApiError } from "../../shared/errors/application-error.ts";

// hash the configured secret once so both sides have the same byte length.
const expectedWorkerTokenHash = createHash("sha256")
  .update(env.agentSecret)
  .digest();

export function requireWorker(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  // Pull just the token out of the Authorization header.
  const authorization = request.get("authorization") ?? "";
  const token = /^Bearer +(\S+)$/i.exec(authorization)?.[1];

  if(!token || !timingSafeEqual(createHash("sha256").update(token).digest(),expectedWorkerTokenHash)) {
    // let the existing error handler format the 401 response.
    response.setHeader("WWW-Authenticate", "Bearer");
    next(new ApiError(401, "Worker authentication required"));
    return;
  }

  // the authenticated request can now reach the execution handler.
  next();
}