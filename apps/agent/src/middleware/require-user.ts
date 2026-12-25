import { createRequireAuth, createSessionReader } from "@repo/auth";

const authUrl =
  process.env.BETTER_AUTH_URL?.trim() ||
  process.env.BACKEND_URL?.trim();

const secret =
  process.env.BETTER_AUTH_SECRET?.trim();

if (!authUrl || !secret) {
  throw new Error(
    "Set BETTER_AUTH_SECRET and BETTER_AUTH_URL or BACKEND_URL"
  );
}

export const getAuthSession = createSessionReader(
  authUrl,
  secret
);

export const requireAuth = createRequireAuth(
  getAuthSession
);