import cors from "cors";
import express from "express";
import { env } from "./config/env.ts";
import { errorMiddleware } from "./middleware/error.middleware.ts";
import { authApiRouter, betterAuthRouter } from "./modules/auth/auth.routes.ts";

export const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: env.clientUrl, credentials: true }));

// Better Auth must read the original request body, so mount it before express.json().
app.use("/api/auth", betterAuthRouter);
app.use(express.json({ limit: "1mb" }));
app.use("/api/v1/auth", authApiRouter);
app.get("/health", (_request, response) => response.json({ status: "ok" }));
app.use((_request, response) => response.status(404).json({ success: false, message: "Not found" }));
app.use(errorMiddleware);
