import { auth } from "../../lib/better-auth.ts";

export async function getAuthSession(headers: Headers) {
  return auth.api.getSession({ headers });
}
