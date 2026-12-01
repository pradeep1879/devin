import { Router } from "express";
import { toNodeHandler } from "better-auth/node";
import { getCurrentUser, getSession } from "./auth.controller.ts";
import { requireAuth } from "../../http/middleware/require-user.ts";
import { auth } from "./auth.config.ts";

export const betterAuthRouter = Router();
const betterAuthHandler = toNodeHandler(auth);
betterAuthRouter.all("/", betterAuthHandler);
betterAuthRouter.all("/*splat", betterAuthHandler);

export const authApiRouter = Router();
authApiRouter.get("/session", getSession);
authApiRouter.get("/me", requireAuth, getCurrentUser);
