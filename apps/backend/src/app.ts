import cors from "cors";
import express from "express";
import { env } from "./config/env.ts";

import { authApiRouter, betterAuthRouter } from "./modules/auth/auth.routes.ts";
import { githubWebhookRouter } from "./modules/github/github.webhook.routes.ts";
import { projectRouter } from "./modules/project/project.routes.ts";
import agentRunRouter from "./modules/agent-run/agent-run.routes.ts";
import { errorMiddleware } from "./http/middleware/error-handler.ts";
import { conversationDetailsRouter } from "./modules/conversations/conversation.routes.ts";
import { runRouter } from "./modules/runs/run.routes.ts";
import { internalRouter } from "./http/internal-router.ts";

export const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.get("/health", (req, res) => res.json({ status: "ok" }));

// better Auth and the webhook router must see the request before the global JSON parser.

app.use("/api/auth", betterAuthRouter);
app.use("/api/github", githubWebhookRouter);

app.use(express.json({ limit: "1mb" }));

app.use("/api/v1/internal", internalRouter);
app.use("/api/v1/auth", authApiRouter);
app.use("/api/v1/projects", projectRouter);
app.use("/api/v1/conversations", conversationDetailsRouter);
app.use("/api/v1/runs", runRouter);
app.use("/api/v1", agentRunRouter);

// keep the original route available for existing callers.
app.use("/api/projects", projectRouter);

app.use((req, res) =>
  res.status(404).json({ success: false, message: "Not found" }),
);

app.use(errorMiddleware);
