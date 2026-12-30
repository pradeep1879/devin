import cors from "cors";
import express from "express";
import { env } from "./config/env.ts";
import { authApiRouter, betterAuthRouter } from "./modules/auth/auth.routes.ts";
import { errorMiddleware } from "./middleware/error-handler.ts";
import { githubRouter } from "./modules/github/github-routes.ts";
import projectRouter from "./modules/project/project.routes.ts";
import sandboxRouter from "./modules/sandbox/sandbox.routes.ts";
import messageRouter from "./modules/message/message.routes.ts";
import conversationRouter from "./modules/conversations/conversation.routes.ts";
import pullRequestRouter from "./modules/github-pr/pull-request.routes.ts";
import diffRouter from "./modules/diff/diff.routes.ts"
import previewRouter from "./modules/preview/preview.routes.ts";

export const app = express();
app.use((req, res, next) => {
  console.log(req.method, req.path);

  next();
});
app.disable("x-powered-by");
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.get("/health", (req, res) => res.json({ status: "ok" }));

// better Auth and the webhook router must see the request before the global JSON parser.

app.use("/api/auth", betterAuthRouter);
app.use("/api/github", githubRouter);

app.use(express.json({ limit: "1mb" }));

app.use("/api/v1/auth", authApiRouter);

// internal agent routes
app.use("/api/v1/internal/sandbox", sandboxRouter);

// user routes
app.use("/api/v1", conversationRouter);
app.use("/api/v1/projects", projectRouter);
app.use("/api/v1/conversations", messageRouter);
app.use("/api/v1/conversations", pullRequestRouter);
app.use("/api/v1/conversations", diffRouter);
app.use("/api/v1/conversations", previewRouter);



app.use((req, res) =>
  res.status(404).json({ success: false, message: "Not found" }),
);

app.use(errorMiddleware);
