import { createHmac } from "node:crypto";

import { ApiError } from "../../shared/errors/application-error.ts";
import { getRun } from "./run.service.ts";
import { env } from "../../config/env.ts";

const TOKEN_TTL_SECONDS = 120;

export async function issueRunStreamToken(
  userId: string,
  runId: string,
): Promise<string> {
  // the existing lookup returns 404 if this user cannot access the run.
  await getRun(userId, runId);

  const secret = env.runStreamTokenSecret;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) {
    throw new ApiError(503, "Run streaming is unavailable");
  }

  const expiresAt = Math.floor(Date.now() / 1_000) + TOKEN_TTL_SECONDS;
  const payload = Buffer.from(
    JSON.stringify({
      iss: "backend",
      aud: "agent",
      sub: userId,
      runId,
      scope: "run:stream",
      exp: expiresAt,
    }),
  ).toString("base64url");

  const signature = createHmac("sha256", Buffer.from(secret, "hex"))
    .update(payload)
    .digest("base64url");

  return `${payload}.${signature}`;
}