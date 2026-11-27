import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../services/api/client";

export function GitHubSetupPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const installationId = searchParams.get("installation_id");
    const setupAction = searchParams.get("setup_action");
    const state = searchParams.get("state");
    if (!installationId || !state || (setupAction !== "install" && setupAction !== "update")) {
      setError("The GitHub setup link is missing required information.");
      return;
    }
    let active = true;
    setError(null);
    void api.post("/github/callback", { installationId, setupAction, state })
      .then(() => { if (active) navigate("/?github=connected", { replace: true }); })
      .catch(() => { if (active) setError("We couldn’t verify this GitHub installation. Try again or restart the connection."); });
    return () => { active = false; };
  }, [attempt, navigate, searchParams]);

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-live="polite">
        <div className="brand-mark">✳</div>
        <p className="eyebrow">GITHUB CONNECTION</p>
        <h1>{error ? "Connection needs attention" : "Verifying installation…"}</h1>
        <p className="muted">{error ?? "Cloud Agent is checking the installation with GitHub."}</p>
        {error && <div className="auth-form"><button className="button button-primary" onClick={() => setAttempt((value) => value + 1)}>Retry verification</button><button className="text-button" onClick={() => navigate("/", { replace: true })}>Back to workspace</button></div>}
      </section>
    </main>
  );
}
