import { getApiErrorMessage } from "@/lib/api-client";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  completeGitHubSetup,
  refreshGitHubInstallation,
} from "./services/github-api";

export function useSetup() {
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

    async function setup() {
      if (
        !Number.isSafeInteger(installationId) ||
        installationId <= 0 ||
        !["install", "update"].includes(setupAction) ||
        ((setupAction === "install" || state) && !/^[a-f0-9]{64}$/i.test(state))
      )
        throw new Error("Invalid GitHub installation callback.");
      if (setupAction === "update" && !state) {
        await refreshGitHubInstallation(installationId);
      } else {
        const result = await completeGitHubSetup({
          installationId,
          setupAction,
          state,
        });

        if (result.authorizationRequired) {
          window.location.replace(result.url);
          return;
        }
      }

      navigate("/?setup=complete", { replace: true });
    }

    void setup().catch((reason: unknown) => {
      setError(getApiErrorMessage(reason, "Could not finish GitHub setup"));
    });
  }, [navigate, searchParams]);

  return error;
}
