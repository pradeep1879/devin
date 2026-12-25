import { prisma } from "@repo/db";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";

export function sessionOptions(
  baseURL: string,
  secret: string
) {
  if (secret.length < 32) {
    throw new Error(
      "BETTER_AUTH_SECRET must be at least 32 characters"
    );
  }

  return {
    appName: "Cloud Agent",

    baseURL,

    secret,

    database: prismaAdapter(prisma, {
      provider: "postgresql",
    }),

    advanced: {
      useSecureCookies: new URL(baseURL).protocol === "https:",
    },
  };
}

export function createSessionReader(
  baseURL: string,
  secret: string
) {
  const reader = betterAuth({
    ...sessionOptions(baseURL, secret),

    session: {
      deferSessionRefresh: true,
    },
  });

  return (headers: Headers) => {
    return reader.api.getSession({ headers });
  };
}