import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.ts";

const ttlSeconds = 600;

export function createSetupState(userId: string) {
  const payload = `${userId}.${Math.floor(Date.now() / 1000) + ttlSeconds}.${randomBytes(18).toString("base64url")}`;
  const signature = createHmac("sha256", env.betterAuthSecret).update(payload).digest("base64url");
  return `${Buffer.from(payload).toString("base64url")}.${signature}`;
}

export function verifySetupState(state: string, userId: string) {
  const [encoded, signature] = state.split(".");
  if (!encoded || !signature) return false;
  const payload = Buffer.from(encoded, "base64url").toString("utf8");
  const expected = createHmac("sha256", env.betterAuthSecret).update(payload).digest("base64url");
  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes)) return false;
  const [stateUserId, expiry] = payload.split(".");
  return stateUserId === userId && Number(expiry) > Math.floor(Date.now() / 1000);
}
