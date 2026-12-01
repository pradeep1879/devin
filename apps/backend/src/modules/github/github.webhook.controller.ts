import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../../shared/errors/application-error.ts";
import { env } from "../../config/env.ts";
import {
  listUserGitHubInstallations,
  listUserGitHubRepositories,
} from "./github.installation.repository.ts";
import {
  completeGitHubInstallation,
  createInstallationState,
  isValidInstallationState,
  refreshUserGitHubInstallation,
} from "./github.installation.service.ts";
import {
  processGitHubWebhookEvent,
  type GitHubWebhookPayload,
} from "./github.webhook.service.ts";
import { verifyGitHubWebhookSignature } from "./github.webhook.utils.ts";

export async function handleGitHubWebhook(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const rawBody = request.body;
  const signature = request.get("x-hub-signature-256");
  const hasRawBody = Buffer.isBuffer(rawBody);
  const signatureValid =
    hasRawBody &&
    verifyGitHubWebhookSignature(rawBody, signature, env.githubWebhookSecret);

  console.info("GitHub webhook signature diagnostics", {
    secretExists: Boolean(env.githubWebhookSecret),
    signatureHeaderExists: Boolean(signature),
    rawBodyLength: hasRawBody ? rawBody.length : null,
    signatureVerificationSucceeded: signatureValid,
  });

  if (!signatureValid) {
    response
      .status(401)
      .json({ success: false, message: "Invalid webhook signature" });
    return;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    response
      .status(400)
      .json({ success: false, message: "Invalid webhook payload" });
    return;
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    response
      .status(400)
      .json({ success: false, message: "Invalid webhook payload" });
    return;
  }

  try {
    await processGitHubWebhookEvent(
      request.get("x-github-event"),
      payload as GitHubWebhookPayload,
    );
    response.status(200).json({ success: true });
  } catch (error) {
    next(error);
  }
}

export async function installGitHubAppController(
  _request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) throw new ApiError(401, "Authentication required");

    const { installationUrl } = await createInstallationState(userId);
    response.status(200).json({ success: true, url: installationUrl });
  } catch (error) {
    next(error);
  }
}

export async function githubSetupCallbackController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { installationId, setupAction, state } = request.body ?? {};
    if (
      typeof installationId !== "number" ||
      typeof setupAction !== "string" ||
      typeof state !== "string"
    ) {
      throw new ApiError(
        400,
        "Invalid GitHub installation callback parameters",
      );
    }

    const result = await completeGitHubInstallation(
      installationId,
      setupAction as "install" | "update",
      state,
    );
    response.status(200).json({
      success: true,
      message: "GitHub installation is ready",
      ...result,
    });
  } catch (error) {
    next(error);
  }
}

export async function redirectGitHubSetupCallbackController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const installationId = readSingleQueryValue(
      request.query.installation_id,
      "installation ID",
    );
    const setupAction = readSingleQueryValue(
      request.query.setup_action,
      "setup action",
    );
    const state = readSingleQueryValue(request.query.state, "state");
    const numericInstallationId = Number(installationId);

    if (
      !installationId ||
      !/^\d+$/.test(installationId) ||
      !Number.isSafeInteger(numericInstallationId) ||
      numericInstallationId <= 0
    ) {
      throw new ApiError(
        400,
        "Invalid GitHub installation callback parameters",
      );
    }
    if (setupAction !== "install" && setupAction !== "update") {
      throw new ApiError(400, "Unsupported GitHub setup action");
    }
    if (
      (setupAction === "install" && !isValidInstallationState(state ?? "")) ||
      (state !== undefined && !isValidInstallationState(state))
    ) {
      throw new ApiError(400, "Invalid or missing GitHub installation state");
    }

    const target = new URL("/github/setup", env.clientUrl);
    target.searchParams.set("installation_id", installationId);
    target.searchParams.set("setup_action", setupAction);
    if (state) target.searchParams.set("state", state);
    response.redirect(302, target.toString());
  } catch (error) {
    next(error);
  }
}

export async function refreshGitHubInstallationController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) throw new ApiError(401, "Authentication required");

    const { installationId } = request.body ?? {};
    if (typeof installationId !== "number") {
      throw new ApiError(400, "Invalid GitHub installation ID");
    }

    const result = await refreshUserGitHubInstallation(userId, installationId);
    response.status(200).json({
      success: true,
      message: "GitHub installation is synchronized",
      ...result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getGitHubInstallationsController(
  _request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) throw new ApiError(401, "Authentication required");

    response.status(200).json({
      success: true,
      installations: await listUserGitHubInstallations(userId),
    });
  } catch (error) {
    next(error);
  }
}

function readSingleQueryValue(
  value: unknown,
  name: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string")
    throw new ApiError(400, `Invalid ${name} filter`);
  return value;
}

export async function getGitHubRepositoriesController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) throw new ApiError(401, "Authentication required");

    const search = readSingleQueryValue(request.query.search, "search")?.trim();
    const owner = readSingleQueryValue(request.query.owner, "owner")?.trim();
    const visibility = readSingleQueryValue(
      request.query.visibility,
      "visibility",
    );

    if (search && search.length > 100)
      throw new ApiError(400, "Search is too long");
    if (
      owner &&
      (owner.length > 39 || !/^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(owner))
    ) {
      throw new ApiError(400, "Invalid owner filter");
    }
    if (
      visibility &&
      visibility !== "all" &&
      visibility !== "public" &&
      visibility !== "private"
    ) {
      throw new ApiError(400, "Visibility must be public, private, or all");
    }
    const visibilityFilter =
      visibility === "public" || visibility === "private"
        ? visibility
        : undefined;

    response.status(200).json({
      success: true,
      repositories: await listUserGitHubRepositories(userId, {
        search: search || undefined,
        owner: owner || undefined,
        visibility: visibilityFilter,
      }),
    });
  } catch (error) {
    next(error);
  }
}
