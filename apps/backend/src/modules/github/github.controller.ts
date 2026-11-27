import type { RequestHandler } from "express";
import { env } from "../../config/env.ts";
import { authenticatedUser } from "../../middleware/auth.middleware.ts";
import { BadRequestError, NotFoundError } from "../../utils/errors.ts";
import { createGitHubProject } from "../project/project.service.ts";
import { createInstallationFlow, getInstallations, completeInstallationCallback, disconnectInstallation, listInstallationRepositories, listRepositoryBranches } from "./github.service.ts";
import type { InstallationIdParams, InstallationIdQuery, RepositoryIdParams, SetupCallbackInput, SetupQuery } from "./github.validation.ts";

const setupCookieName = "github_setup_state";

export const startInstallation: RequestHandler = (req, res) => {
  const { state, url } = createInstallationFlow(authenticatedUser(req).id);
  res.cookie(setupCookieName, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 10 * 60 * 1000,
    path: "/api/github",
  });
  res.json({ url });
};

export const finishSetupRedirect: RequestHandler = async (req, res) => {
  const { installation_id, setup_action, state } = validated<SetupQuery>(req);
  const installation = await completeInstallationCallback(
    authenticatedUser(req).id,
    BigInt(installation_id),
    setup_action,
    state,
    readCookie(req.headers.cookie, setupCookieName),
  );
  res.clearCookie(setupCookieName, { path: "/api/github" });
  res.redirect(302, `${env.clientUrl}/?github=connected`);
};

export const finishSetupJson: RequestHandler = async (req, res) => {
  const { installationId, setupAction, state } = validated<SetupCallbackInput>(req);
  const installation = await completeInstallationCallback(
    authenticatedUser(req).id,
    BigInt(installationId),
    setupAction,
    state,
    readCookie(req.headers.cookie, setupCookieName),
  );
  res.clearCookie(setupCookieName, { path: "/api/github" });
  res.json({ installation });
};

export const listInstallations: RequestHandler = async (req, res) => {
  const installations = await getInstallations(authenticatedUser(req).id);
  res.json({ installations });
};

export const deleteInstallation: RequestHandler = async (req, res) => {
  const { installationId } = validated<InstallationIdParams>(req);
  await disconnectInstallation(authenticatedUser(req).id, BigInt(installationId));
  res.status(204).end();
};

export const getInstallationStatus: RequestHandler = async (req, res) => {
  const installations = await getInstallations(authenticatedUser(req).id);
  res.json({
    connected: installations.length > 0,
    installations: installations.map(({ accountLogin, accountType }) => ({ accountLogin, accountType })),
  });
};

export const listRepositories: RequestHandler = async (req, res) => {
  const { installationId } = validated<InstallationIdQuery>(req);
  const repositories = await listInstallationRepositories(authenticatedUser(req).id, BigInt(installationId));
  res.json({ repositories });
};

export const listBranches: RequestHandler = async (req, res) => {
  const { repositoryId } = validated<RepositoryIdParams>(req);
  const branches = await listRepositoryBranches(authenticatedUser(req).id, BigInt(repositoryId));
  if (!branches) throw new NotFoundError("Repository not found");
  res.json({ branches });
};

export const connectRepository: RequestHandler = async (req, res) => {
  const project = await createGitHubProject(authenticatedUser(req).id, validatedValue(req));
  res.status(201).json({ project });
};

function validated<TValue>(req: Parameters<RequestHandler>[0]): TValue {
  if (req.validated === undefined) throw new BadRequestError("Invalid request");
  return req.validated as TValue;
}

function validatedValue(req: Parameters<RequestHandler>[0]) {
  if (req.validated === undefined) throw new BadRequestError("Invalid request");
  return req.validated;
}

function readCookie(header: string | undefined, name: string): string | undefined {
  return header?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
}
