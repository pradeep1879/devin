import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import type { GithubProfile } from "better-auth/social-providers";
import { env } from "../config/env.ts";
import { prisma } from "./prisma.ts";

const backendUrl = new URL(env.backendUrl);
const isLocalBackend = ["localhost", "127.0.0.1"].includes(backendUrl.hostname);

export const auth = betterAuth({
  appName: "Cloud Agent",
  baseURL: env.backendUrl,
  secret: env.betterAuthSecret,
  trustedOrigins: [env.clientUrl, env.backendUrl],
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    requireEmailVerification: false,
    password: {
      hash: (password) => Bun.password.hash(password),
      verify: ({ hash, password }) => Bun.password.verify(password, hash),
    },
  },
  socialProviders: {
    google: {
      clientId: env.googleClientId,
      clientSecret: env.googleClientSecret,
      requireEmailVerification: true,
      prompt: "select_account",
    },
    github: {
      clientId: env.githubClientId,
      clientSecret: env.githubClientSecret,
      // GitHub is also an account creation option. getUserInfo only returns a
      // verified GitHub email, so Better Auth can safely create a verified
      // user when no matching Cloud Agent account exists.
      disableImplicitSignUp: false,
      // GitHub's verified-email lookup below is authoritative in local development;
      // production still requires the stored local account to be verified.
      requireEmailVerification: !isLocalBackend,
      async getUserInfo(token) {
        const headers = {
          Authorization: `Bearer ${token.accessToken}`,
          "User-Agent": "Cloud Agent",
          Accept: "application/vnd.github+json",
        };
        const [profileResponse, emailsResponse] = await Promise.all([
          fetch("https://api.github.com/user", { headers }),
          fetch("https://api.github.com/user/emails", { headers }),
        ]);
        if (!profileResponse.ok || !emailsResponse.ok) return null;

        const profile = await profileResponse.json() as GithubProfile;
        const emails = await emailsResponse.json() as Array<{
          email: string;
          primary: boolean;
          verified: boolean;
        }>;
        const verifiedEmail = emails.find((item) => item.primary && item.verified)
          ?? emails.find((item) => item.verified);
        if (!verifiedEmail) return null;

        return {
          user: {
            name: profile.name || profile.login || "",
            email: verifiedEmail.email,
            image: profile.avatar_url,
            emailVerified: true,
          },
          data: profile,
        };
      },
    },
  },
  account: {
    accountLinking: {
      enabled: true,
      allowDifferentEmails: false,
      requireLocalEmailVerified: !isLocalBackend,
    },
  },
  advanced: { useSecureCookies: backendUrl.protocol === "https:" },
});
