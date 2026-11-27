import { env } from "./env.ts";

export const githubConfig = {
  appId: env.githubAppId,
  clientId: env.githubClientId,
  clientSecret: env.githubClientSecret,
  privateKey: env.githubPrivateKey,
  appSlug: env.githubAppSlug,
  webhookSecret: env.githubWebhookSecret,
};
