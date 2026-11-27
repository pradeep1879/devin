import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { logger } from "../config/logger.ts";
import { BadRequestError, ConflictError, InternalServerError, NotFoundError, AppError } from "../utils/errors.ts";
import { errorResponse } from "../utils/api-response.ts";

export const errorMiddleware: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const normalized = normalizeError(error);
  if (normalized.statusCode >= 500) {
    logger.error({ errorName: error instanceof Error ? error.name : "UnknownError", status: normalized.statusCode }, "Request failed");
  } else {
    logger.info({ status: normalized.statusCode }, "Request rejected");
  }
  res.status(normalized.statusCode).json(errorResponse(normalized.expose ? normalized.message : "Internal server error"));
};

function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) return new BadRequestError(error.issues[0]?.message ?? "Invalid request");
  const code = getErrorCode(error);
  if (code === "P2002") return new ConflictError("A record with these details already exists");
  if (code === "P2025") return new NotFoundError("Record not found");
  if (code === "P2003") return new BadRequestError("A related record does not exist");
  if (error instanceof SyntaxError && "body" in error) return new BadRequestError("Invalid JSON request body");
  return new InternalServerError();
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}
