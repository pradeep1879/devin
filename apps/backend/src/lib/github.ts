import { App } from "octokit";
import { env } from "../config/env.ts";

export const githubApp = new App({
  appId: env.githubAppId,
  privateKey: env.githubPrivateKey.replace(/\\n/g, "\n"),
});

export async function getInstallationOctokit(installationId: number) {
  return githubApp.getInstallationOctokit(installationId);
}
