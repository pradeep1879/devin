import dotenv from "dotenv";
import { randomBytes } from "node:crypto";
import path from "node:path";

dotenv.config({ path: path.resolve(import.meta.dir, "../../.env") });

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 3001),
  backendUrl: process.env.BACKEND_URL ?? "http://localhost:3001",
  clientUrl: process.env.CLIENT_URL ?? "http://localhost:3000",
  betterAuthSecret: process.env.BETTER_AUTH_SECRET?.trim() ?? (process.env.NODE_ENV === "production"
    ? required("BETTER_AUTH_SECRET")
    : randomBytes(32).toString("base64url")),
  githubAppId: required("GITHUB_APP_ID"),
  githubClientId: required("GITHUB_CLIENT_ID"),
  githubClientSecret: required("GITHUB_CLIENT_SECRET"),
  githubPrivateKey: required("GITHUB_PRIVATE_KEY").replace(/\\n/g, "\n"),
  githubAppSlug: required("GITHUB_APP_SLUG"),
  githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET?.trim(),
  uploadDirectory: path.resolve(process.env.UPLOAD_DIRECTORY ?? "./storage"),
  logLevel: process.env.LOG_LEVEL ?? "info",
};

export function validateGitHubSettings(settings: { appId: string; privateKey: string; appSlug: string }) {
  const { appId, privateKey, appSlug } = settings;
  if (!appId.trim() || !privateKey.trim() || !appSlug.trim()) {
    throw new Error("GitHub App configuration is incomplete");
  }
  if (!/^\d+$/.test(appId)) {
    throw new Error("GITHUB_APP_ID must be numeric");
  }
  if (!privateKey.includes("-----BEGIN") || !privateKey.includes("PRIVATE KEY-----")) {
    throw new Error("GITHUB_PRIVATE_KEY must be a PEM encoded private key");
  }
  if (!/^[a-z0-9-]+$/.test(appSlug)) {
    throw new Error("GITHUB_APP_SLUG is invalid");
  }
}

validateGitHubSettings({ appId: env.githubAppId, privateKey: env.githubPrivateKey, appSlug: env.githubAppSlug });
if (env.betterAuthSecret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET must be at least 32 characters");
}
if (!Number.isInteger(env.port) || env.port < 1 || env.port > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

for (const [name, value] of [["BACKEND_URL", env.backendUrl], ["CLIENT_URL", env.clientUrl]] as const) {
  try {
    new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
}
