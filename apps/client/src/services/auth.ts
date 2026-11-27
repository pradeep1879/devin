import { createAuthClient } from "better-auth/react";
import { apiBase } from "./apiBase";

export const authClient = createAuthClient({
  baseURL: apiBase,
  fetchOptions: { credentials: "include" },
});
