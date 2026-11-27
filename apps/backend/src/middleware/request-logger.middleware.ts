import type { RequestHandler } from "express";
import { logger } from "../config/logger.ts";

export const requestLoggerMiddleware: RequestHandler = (req, res, next) => {
  const startedAt = Date.now();
  res.on("finish", () => logger.info({
    method: req.method,
    route: req.path,
    status: res.statusCode,
    durationMs: Date.now() - startedAt,
  }, "API request"));
  next();
};
