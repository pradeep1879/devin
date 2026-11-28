import { Router } from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "../../lib/better-auth.ts";
import { requireAuth } from "../../middleware/auth.middleware.ts";
import { getCurrentUser, getSession } from "./auth.controller.ts";

export const betterAuthRouter = Router();
const betterAuthHandler = toNodeHandler(auth);
betterAuthRouter.all("/", betterAuthHandler);
betterAuthRouter.all("/*splat", betterAuthHandler);

export const authApiRouter = Router();
authApiRouter.get("/session", getSession);
authApiRouter.get("/me", requireAuth, getCurrentUser);
