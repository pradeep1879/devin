import type { Session, User } from "better-auth";
import { fromNodeHeaders } from "better-auth/node";
import type { RequestHandler } from "express";

export type AuthSession = {
  user: User;
  session: Session;
};

type SessionReader = (
  headers: Headers
) => Promise<AuthSession | null>;

declare global {
  namespace Express {
    interface Locals {
      authSession?: AuthSession;
    }
  }
}

export function createRequireAuth(
  getSession: SessionReader
): RequestHandler {
  return async (req, res, next) => {
    const session = await getSession(
      fromNodeHeaders(req.headers)
    );

    if (!session) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });

      return;
    }

    res.locals.authSession = session;

    next();
  };
}