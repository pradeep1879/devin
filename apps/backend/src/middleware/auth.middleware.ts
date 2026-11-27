import { fromNodeHeaders } from "better-auth/node";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { SessionUser } from "../types/common.types.ts";
import { UnauthorizedError } from "../utils/errors.ts";
import { getAuthSession } from "../modules/auth/auth.service.ts";

export const requireAuth: RequestHandler = async (request, _response, next) => {
  await createRequireAuth((headers) => getAuthSession(headers))(request, _response, next);
};

export function createRequireAuth(
  getSession: (headers: Headers) => Promise<{ user: SessionUser } | null>,
) {
  return async function authenticate(
    request: Request,
    response: Response,
    next: NextFunction,
  ) {
    try {
      const result = await getSession(fromNodeHeaders(request.headers));
      if (!result) throw new UnauthorizedError();
      request.user = result.user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function authenticatedUser(request: Request): SessionUser {
  if (!request.user) throw new UnauthorizedError();
  return request.user;
}
