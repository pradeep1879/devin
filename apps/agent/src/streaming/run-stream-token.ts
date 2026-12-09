import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const claimsSchema = z.object({
  iss: z.literal("backend"),
  aud: z.literal("agent"),
  sub: z.string().min(1),
  runId: z.uuid(),
  scope: z.literal("run:stream"),
  exp: z.int().positive(),
});

export function verifyRunStreamToken(token: string, runId: string) {
  const secret = process.env.RUN_STREAM_TOKEN_SECRET;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) {
    throw new Error("RUN_STREAM_TOKEN_SECRET is missing or invalid");
  }

  const [payload, signature, extra] = token.split(".");
  if(!payload || !signature || extra !== undefined || !/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) {
    return null;
  }

  const expectedSignature = createHmac("sha256", Buffer.from(secret, "hex"))
    .update(payload)
    .digest("base64url");

  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
    return null;
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  const claims = claimsSchema.safeParse(decoded);
  if(
    !claims.success ||
    claims.data.runId !== runId ||
    claims.data.exp <= Math.floor(Date.now() / 1_000)
  ){
    return null;
  }

  return claims.data;
}