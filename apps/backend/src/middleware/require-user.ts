import { createRequireAuth } from "@repo/auth";
import { getAuthSession } from "../modules/auth/auth.service";

export const requireAuth = createRequireAuth(
  getAuthSession
);