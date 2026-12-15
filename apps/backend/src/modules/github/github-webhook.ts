import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env";

export function verifyWebhookSignature(
  rawBody: Buffer,
  signature: string | undefined
): boolean {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }

  const expected = createHmac(
    "sha256",
    env.githubWebhookSecret
  )
    .update(rawBody)
    .digest();

  const received = Buffer.from(signature.slice(7), "hex");

  return timingSafeEqual(expected, received);
}