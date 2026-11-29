import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  completeGitHubSetup,
  refreshGitHubInstallation,
} from "../services/github-api";

export function GitHubSetupPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const installationId = Number(searchParams.get("installation_id"));
    const setupAction = searchParams.get("setup_action") ?? "";
    const state = searchParams.get("state") ?? "";

    const setup =
      setupAction === "update" && !state
        ? refreshGitHubInstallation(installationId)
        : completeGitHubSetup({ installationId, setupAction, state });

    void setup
      .then(() => navigate("/?setup=complete", { replace: true }))
      .catch((reason: unknown) => {
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not finish GitHub setup",
        );
      });
  }, [navigate, searchParams]);

  return (
    <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-slate-900/90 p-7 shadow-2xl sm:p-9">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300">
        GitHub setup
      </p>
      {error ? (
        <>
          <h1 className="mt-4 text-2xl font-semibold text-white">
            Could not finish connecting GitHub
          </h1>
          <p className="mt-3 text-sm leading-6 text-rose-100" role="alert">
            {error}
          </p>
          <Link
            className="mt-6 inline-flex rounded-xl bg-violet-400 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-violet-300"
            to="/"
          >
            Return to workspace
          </Link>
        </>
      ) : (
        <>
          <h1 className="mt-4 text-2xl font-semibold text-white">
            Finishing GitHub setup…
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-400" role="status">
            We’re validating the one-time installation state and syncing
            accessible repositories.
          </p>
        </>
      )}
    </section>
  );
}
