import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";
import { githubConfig } from "../config/github.ts";

export function createGitHubAppAuth() {
  return createAppAuth({
    appId: githubConfig.appId,
    clientId: githubConfig.clientId,
    clientSecret: githubConfig.clientSecret,
    privateKey: githubConfig.privateKey,
  });
}

export function createOctokit(token: string) {
  return new Octokit({ auth: token });
}
