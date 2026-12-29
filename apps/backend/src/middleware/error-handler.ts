import type { ErrorRequestHandler } from "express";
import { ApiError } from "../shared/errors/application-error";

export const errorMiddleware: ErrorRequestHandler = (
  error,
  _request,
  response,
  next,
) => {
  if (response.headersSent) {
    return next(error);
  }

  if (error instanceof ApiError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });

    return;
  }

  console.error(
    "Request failed",
    error instanceof Error ? error.message : "Unknown error",
  );

  response.status(500).json({
    success: false,
    message: "An unexpected error occurred",
  });
};