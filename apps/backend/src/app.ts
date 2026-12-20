import cors from "cors";
import express from "express";
import { env } from "./config/env.ts";

import { authApiRouter, betterAuthRouter } from "./modules/auth/auth.routes.ts";

import { errorMiddleware } from "./middleware/error-handler.ts";

import { runRouter } from "./modules/runs/run.routes.ts";
import { githubRouter } from "./modules/github/github-routes.ts";
import projectRouter from "./modules/project/project.routes.ts";
import sandboxRouter from "./modules/sandbox/sandbox.routes.ts";
import messageRouter from "./modules/message/message.routes.ts";

export const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.get("/health", (req, res) => res.json({ status: "ok" }));

// better Auth and the webhook router must see the request before the global JSON parser.

app.use("/api/auth", betterAuthRouter);
app.use("/api/github", githubRouter);

app.use(express.json({ limit: "1mb" }));

app.use("/api/v1/auth", authApiRouter);
app.use("/api/v1/projects", projectRouter);
app.use("/api/v1/messages", messageRouter);
app.use("/api/v1/runs", runRouter);


// internal sandbox routes
app.use("/api/v1/internal/sandbox", sandboxRouter)

app.use((req, res) =>
  res.status(404).json({ success: false, message: "Not found" }),
);

app.use(errorMiddleware);
