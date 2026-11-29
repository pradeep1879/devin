import type { Request, Response, NextFunction } from "express";

export function internalAuth(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const authHeader = req.headers.authorization;
  const expectedSecret = process.env.AGENT_SECRET;
  console.log("env from agent:", process.env.AGENT_SECRET)

  if (!expectedSecret || authHeader !== `Bearer ${expectedSecret}`) {
    res.status(401).json({
      success: false,
      message: "Unauthorized",
    });
    return;
  }

  next();
}