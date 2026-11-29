import cors from "cors";
import express from "express";
import { env } from "./config/env.ts";
import { errorMiddleware } from "./middleware/error.middleware.ts";
import { authApiRouter, betterAuthRouter } from "./modules/auth/auth.routes.ts";
import { githubWebhookRouter } from "./modules/github/github.webhook.routes.ts";
import { projectRouter } from "./modules/project/project.routes.ts";
import agentRunRouter from "./modules/agent-run/agent-run.routes.ts";

export const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.get("/health", (request, response) => response.json({ status: "ok" }));

// Better Auth and the webhook router must see the request before the global JSON parser.

app.use("/api/auth", betterAuthRouter);
app.use("/api/github", githubWebhookRouter);

app.use(express.json({ limit: "1mb" }));

app.use("/api/v1/auth", authApiRouter);
app.use("/api/v1/projects", projectRouter);
app.use("/api/v1", agentRunRouter);

// Keep the original route available for existing callers.
app.use("/api/projects", projectRouter);
app.use((request, response) =>
  response.status(404).json({ success: false, message: "Not found" }),
);

app.use(errorMiddleware);
