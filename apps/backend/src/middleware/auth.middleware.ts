import { fromNodeHeaders } from "better-auth/node";
import type { NextFunction, Request, Response } from "express";
import type { AuthSession } from "../types/auth.types.ts";
import { getAuthSession } from "../modules/auth/auth.service.ts";

export async function requireAuth(request: Request, response: Response, next: NextFunction) {
  console.log("session: ", )
  try {
    const session = await getAuthSession(fromNodeHeaders(request.headers));
    if (!session) {
      response.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    response.locals.authSession = session;
    next();
  } catch (error) {
    next(error);
  }
}
