import type { getAuthSession } from "../modules/auth/auth.service.ts";

export type AuthSession = NonNullable<Awaited<ReturnType<typeof getAuthSession>>>;

declare global {
  namespace Express {
    interface Locals {
      authSession?: AuthSession;
    }
  }
}
