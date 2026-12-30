import { useMutation } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { Dialog, Failure, Spinner } from "@/components/ui";
import { authClient } from "../auth/services/auth-client";
export function Account({
  name,
  email,
  close,
}: {
  name: string;
  email: string;
  close: () => void;
}) {
  const logout = useMutation({
    mutationFn: async () => {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message);
      window.location.replace("/login");
    },
  });
  return (
    <Dialog title="Account" close={close} busy={logout.isPending}>
      <div className="row profile">
        <span className="avatar">{(name || email).slice(0, 1)}</span>
        <div className="cut">
          <h3 className="cut">{name}</h3>
          <small>{email}</small>
        </div>
      </div>
      <Failure error={logout.error} />
      <button
        className="btn full"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        {logout.isPending ? <Spinner /> : <LogOut />}Sign out
      </button>
    </Dialog>
  );
}
