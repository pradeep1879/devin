import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { env } from "../config/env.ts";
import { prisma } from "./prisma.ts";

export const auth = betterAuth({
  appName: "Cloud Agent",
  baseURL: env.backendUrl,
  secret: env.betterAuthSecret,
  trustedOrigins: [env.clientUrl],
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    requireEmailVerification: false,
  },
  advanced: { useSecureCookies: process.env.NODE_ENV === "production" },
});
