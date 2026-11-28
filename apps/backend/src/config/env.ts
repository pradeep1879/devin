import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(import.meta.dir, "../../.env") });

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const port = Number(process.env.PORT ?? 3005);
const backendCandidates = [process.env.BETTER_AUTH_URL, process.env.BACKEND_URL]
  .filter((value): value is string => Boolean(value?.trim()));
const backendUrl = backendCandidates[0] ?? `http://localhost:${port}`;
const clientUrl = process.env.CLIENT_URL ?? "http://localhost:3000";

for (const [name, value] of [["BETTER_AUTH_URL", backendUrl], ["CLIENT_URL", clientUrl]] as const) {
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
  githubClientId: required("GITHUB_CLIENT_ID"),
  githubClientSecret: required("GITHUB_CLIENT_SECRET"),
};
