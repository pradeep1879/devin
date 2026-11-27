import type { RequestHandler } from "express";
import { NotFoundError } from "../utils/errors.ts";

export const notFoundMiddleware: RequestHandler = (_req, _res, next) => {
  next(new NotFoundError("Not found"));
};
