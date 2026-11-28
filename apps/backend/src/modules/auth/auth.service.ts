import { auth } from "../../lib/better-auth.ts";

export function getAuthSession(headers: Headers) {
  return auth.api.getSession({ headers });
}
