import dotenv from "dotenv";
import path from "node:path";

const backendEnvPath = path.resolve(import.meta.dir, "../../.env");
const webhookSecretWasPreloaded =
  process.env.GITHUB_WEBHOOK_SECRET !== undefined;
const backendEnv = dotenv.config({ path: backendEnvPath });
const backendEnvWebhookSecret = backendEnv.parsed?.GITHUB_WEBHOOK_SECRET;

console.info("GitHub webhook secret configuration source", {
  source: webhookSecretWasPreloaded
    ? "preexisting process.env"
    : backendEnvWebhookSecret !== undefined
      ? "apps/backend/.env"
      : "unset",
  preloadedBeforeBackendDotenv: webhookSecretWasPreloaded,
  appsBackendEnvDefinesSecret: backendEnvWebhookSecret !== undefined,
  effectiveValueMatchesAppsBackendEnv:
    backendEnvWebhookSecret !== undefined &&
    process.env.GITHUB_WEBHOOK_SECRET !== undefined
      ? backendEnvWebhookSecret === process.env.GITHUB_WEBHOOK_SECRET
      : null,
});

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function requiredExact(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const port = Number(process.env.PORT ?? 3005);
const backendCandidates = [
  process.env.BETTER_AUTH_URL,
  process.env.BACKEND_URL,
].filter((value): value is string => Boolean(value?.trim()));
const backendUrl = backendCandidates[0] ?? `http://localhost:${port}`;
const clientUrl = process.env.CLIENT_URL ?? "http://localhost:3001";

for (const [name, value] of [
  ["BETTER_AUTH_URL", backendUrl],
  ["CLIENT_URL", clientUrl],
] as const) {
  try {
    new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
}

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const betterAuthSecret = required("BETTER_AUTH_SECRET");
if (betterAuthSecret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET must be at least 32 characters");
}

export const env = {
  port,
  backendUrl,
  clientUrl,
  betterAuthSecret,
  googleClientId: required("GOOGLE_CLIENT_ID"),
  googleClientSecret: required("GOOGLE_CLIENT_SECRET"),

  githubAppSlug: required("GITHUB_APP_SLUG"),
  githubAppId: required("GITHUB_APP_ID"),
  githubPrivateKey: required("GITHUB_PRIVATE_KEY"),
  githubClientId: required("GITHUB_CLIENT_ID"),
  githubAppCallbackUrl: required("GITHUB_APP_CALLBACK_URL"),
  githubClientSecret: required("GITHUB_CLIENT_SECRET"),

  e2bApiKey: required("E2B_API_KEY"),

  agentSecret: required("AGENT_SECRET"),

  redisUrl: required("QUEUE_REDIS_URL"),
  projectGitStorageDir :required("PROJECT_GIT_STORAGE_DIR"),

  runStreamTokenSecret: required("RUN_STREAM_TOKEN_SECRET"),

  // Keep the exact configured bytes: whitespace can be part of a webhook secret.
  githubWebhookSecret: requiredExact("GITHUB_WEBHOOK_SECRET"),
  upstashRedisRestUrl: required("UPSTASH_REDIS_REST_URL"),
  upstashRedisRestToken: required("UPSTASH_REDIS_REST_TOKEN"),

  awsRegion: required("AWS_REGION"),
  awsAccessKeyId: required("AWS_ACCESS_KEY_ID"),
  awsSecretAccessKey: required("AWS_SECRET_ACCESS_KEY"),
  awsS3Bucket: required("AWS_S3_BUCKET")
};
