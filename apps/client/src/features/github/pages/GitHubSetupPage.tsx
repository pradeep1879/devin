import { Link } from "react-router-dom";
import { Brand } from "@/components/ui";
import { useSetup } from "../useSetup";
export function GitHubSetupPage() {
  const error = useSetup();
  return (
    <div className="auth stack">
      <Brand />
      <h1>GitHub setup</h1>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <Link to="/">Return home and restart installation</Link>
        </>
      ) : (
        <p role="status">Checking installation and syncing repositories…</p>
      )}
    </div>
  );
}
