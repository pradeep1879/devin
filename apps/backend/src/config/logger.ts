import pino from "pino";
import { env } from "./env.ts";

export const logger = pino({
  level: env.logLevel,
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "headers.authorization", "token", "accessToken", "privateKey", "password"],
    censor: "[REDACTED]",
  },
});
