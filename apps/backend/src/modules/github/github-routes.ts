import express, { Router } from "express";
import { verifyWebhookSignature, handleGitHubWebhook } from "./github-webhook";
import { requireAuth } from "../../http/middleware/require-user";
import { completeGitHubAuthorization, getUserInstallations, getUserRepositories, refreshUserGitHubInstallation, startGitHubAuthorization, startGitHubInstallation } from "./github-service";
import { ApiError } from "../../shared/errors/application-error";
import { env } from "../../config/env";

export const githubRouter = Router();

githubRouter.post("/webhook", express.raw({type: "application/json",limit: "1mb",}), async (req, res) => {
    const rawBody = req.body;
    const signature = req.get("x-hub-signature-256");

    if(!Buffer.isBuffer(rawBody) || !verifyWebhookSignature(rawBody, signature)) {
      return res.status(401).json({
        success: false,
        message: "Invalid webhook signature",
      });
    }

    let payload;

    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return res.status(400).json({
        success: false,
        message: "Invalid webhook payload",
      });
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return res.status(400).json({
        success: false,
        message: "Invalid webhook payload",
      });
    }

    const event = req.get("x-github-event");

    await handleGitHubWebhook(event, payload);

    return res.status(200).json({
      success: true,
    });
  }
);

githubRouter.get("/install", requireAuth, async (req, res) => {
  const userId = res.locals.authSession?.user.id;
  if(!userId || typeof userId !== "string"){
    throw new ApiError(400, "userid is not valid")
  }

  const { url } = await startGitHubInstallation(userId);

  return res.status(200).json({
    success: true,
    url,
  });
});


githubRouter.get("/setup", (req, res) => {
  const {
    installation_id,
    setup_action,
    state,
  } = req.query;

  if(
    typeof installation_id !== "string" ||
    !/^\d+$/.test(installation_id) ||
    !Number.isSafeInteger(Number(installation_id)) ||
    Number(installation_id) <= 0
  ) {
    throw new ApiError(400, "Invalid installation ID");
  }

  if (
    setup_action !== "install" &&
    setup_action !== "update"
  ) {
    throw new ApiError(400, "Invalid setup action");
  }

  if (setup_action === "install" || state !== undefined) {
    if (
      typeof state !== "string" ||
      !/^[a-f0-9]{64}$/i.test(state)
    ) {
      throw new ApiError(400, "Invalid installation state");
    }
  }

  const target = new URL("/github/setup", env.clientUrl);

  target.searchParams.set("installation_id", installation_id);
  target.searchParams.set("setup_action", setup_action);

  if (typeof state === "string") {
    target.searchParams.set("state", state);
  }

  return res.redirect(302, target.toString());
});

githubRouter.post("/setup", requireAuth, express.json({ limit: "16kb" }), async (req, res) => {
    const { installationId, setupAction, state } = req.body ?? {};

    const userId = res.locals.authSession?.user.id;

    if (
      !Number.isSafeInteger(installationId) ||
      installationId <= 0
    ) {
      throw new ApiError(400, "Invalid installation ID");
    }

    if (setupAction !== "install" && setupAction !== "update") {
      throw new ApiError(400, "Invalid setup action");
    }

    if (state) {
      if (
        typeof state !== "string" ||
        !/^[a-f0-9]{64}$/i.test(state)
      ) {
        throw new ApiError(400, "Invalid installation state");
      }

      const { url } = await startGitHubAuthorization(
        userId!,
        installationId,
        state
      );

      return res.status(200).json({
        success: true,
        authorizationRequired: true,
        url,
      });
    }

    if (setupAction === "update") {
      const result = await refreshUserGitHubInstallation(
        userId!,
        installationId
      );

      return res.status(200).json({
        success: true,
        ...result,
      });
    }

    throw new ApiError(400, "Installation state is required");
  }
);


githubRouter.get("/authorize/callback", requireAuth, async (req, res) => {
    const { code, state, error } = req.query;

    const userId = res.locals.authSession?.user.id;
    if(!userId || typeof userId !== "string"){
      throw new ApiError(400, "userid is not valid")
    }
    if (error) {
      throw new ApiError(400, "GitHub authorization denied");
    }

    if(typeof code !== "string" ||!code ||typeof state !== "string" ||!/^[a-f0-9]{64}$/i.test(state)){
      throw new ApiError(400, "Invalid authorization callback");
    }

    await completeGitHubAuthorization(
      userId,
      code,
      state
    );

    const target = new URL("/", env.clientUrl);

    target.searchParams.set("setup", "complete");

    return res.redirect(302, target.toString());
  }
);

githubRouter.get("/installations", requireAuth, async (req, res) => {
    const userId = res.locals.authSession?.user.id;


    const installations = await getUserInstallations(userId!);

    return res.status(200).json({
      success: true,
      installations,
    });
  }
);


githubRouter.get("/repositories", requireAuth, async (req, res) => {
    const userId = res.locals.authSession?.user.id;

    const { search, visibility } = req.query;

    if (search !== undefined && typeof search !== "string") {
      throw new ApiError(400, "Invalid search");
    }

    if( visibility !== undefined && visibility !== "all" && visibility !== "public" && visibility !== "private" ) {
      throw new ApiError(400, "Invalid visibility");
    }

    const repositories = await getUserRepositories(userId!, {
      search: search?.trim() || undefined,
      visibility:
        visibility === "public" || visibility === "private"
          ? visibility
          : undefined,
    });

    return res.status(200).json({
      success: true,
      repositories,
    });
  }
);


githubRouter.post("/setup/update", requireAuth, express.json({ limit: "16kb" }),
  async (req, res) => {
    const userId = res.locals.authSession?.user.id;

    const { installationId } = req.body ?? {};

    if (
      !Number.isSafeInteger(installationId) ||
      installationId <= 0
    ) {
      throw new ApiError(400, "Invalid installation ID");
    }

    const result = await refreshUserGitHubInstallation(
      userId!,
      installationId
    );

    return res.status(200).json({
      success: true,
      message: "GitHub installation is synchronized",
      ...result,
    });
  }
);