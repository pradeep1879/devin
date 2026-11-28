import type { ErrorRequestHandler } from "express";

export const errorMiddleware: ErrorRequestHandler = (error, _request, response, _next) => {
  console.error("Request failed", error);
  response.status(500).json({ success: false, message: "An unexpected error occurred" });
};
