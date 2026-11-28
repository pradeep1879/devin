import { authClient } from "../services/auth-client";

export function useAuthSession() {
  return authClient.useSession();
}
