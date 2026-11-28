import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyGitHubWebhookSignature(
  rawBody: Buffer,
  signature: string | undefined,
  secret: string | undefined,
): boolean {
  if (!signature || !secret || !/^sha256=[\da-f]{64}$/i.test(signature)) {
    console.error("Webhook signature format or secret validation failed");
    return false;
  }

  const expected = createHmac("sha256", secret).update(rawBody).digest();

  const received = Buffer.from(signature.slice(7), "hex");

  const sameLength = received.length === expected.length;
  const valid = sameLength && timingSafeEqual(received, expected);

  return valid;
}
