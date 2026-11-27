import { Router } from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "../../lib/better-auth.ts";

export const authRouter = Router();
const handler = toNodeHandler(auth);

authRouter.all("/", handler);
authRouter.all("/*splat", handler);
