import { auth } from "./auth.config.ts";

export function getAuthSession(headers: Headers) {
  return auth.api.getSession({ headers });
}
