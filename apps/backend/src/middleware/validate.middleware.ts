import type { RequestHandler } from "express";
import type { ZodType } from "zod";
import { BadRequestError } from "../utils/errors.ts";

type RequestSource = "body" | "params" | "query";

export function validate<TSchema extends ZodType>(source: RequestSource, schema: TSchema, message?: string): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(new BadRequestError(message ?? result.error.issues[0]?.message ?? "Invalid request"));
      return;
    }
    req.validated = result.data;
    next();
  };
}
