import type { Request, Response, NextFunction } from "express";
import { env } from "../../config/env";

export function requireAgent(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const authorization = req.headers.authorization;

  if (authorization !== `Bearer ${env.agentSecret}`) {
    return res.status(401).json({
      message: "Unauthorized agent",
    });
  }

  next();
}