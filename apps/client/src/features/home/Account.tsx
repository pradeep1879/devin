import { useMutation } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { Dialog, Failure } from "@/components/ui";
import { authClient } from "../auth/services/auth-client";
export function Account({
  email,
  close,
}: {
  email: string;
  close: () => void;
}) {
  const logout = useMutation({
    mutationFn: async () => {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message);
    },
  });
  return (
    <Dialog title="Account" close={close}>
      <div className="stack">
        <p>{email}</p>
        <Failure error={logout.error} />
        <button disabled={logout.isPending} onClick={() => logout.mutate()}>
          <LogOut />
          {logout.isPending ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </Dialog>
  );
}
