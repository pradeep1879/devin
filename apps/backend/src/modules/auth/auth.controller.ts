import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response } from "express";
import { getAuthSession } from "./auth.service.ts";

export async function getSession(request: Request, response: Response) {
  const session = await getAuthSession(fromNodeHeaders(request.headers));
  response.json(session);
}

export function getCurrentUser(_request: Request, response: Response) {
  const session = response.locals.authSession;
  if (!session) {
    response.status(401).json({ success: false, message: "Authentication required" });
    return;
  }
  response.json({ user: session.user });
}
