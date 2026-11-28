import {
  synchronizeKnownInstallation,
  updateKnownInstallationStatus,
} from "./github.installation.service.ts";

export type GitHubWebhookPayload = {
  action?: unknown;
  installation?: {
    id?: unknown;
    account?: { id?: unknown } | null;
  } | null;
};

type WebhookDependencies = {
  synchronizeInstallation: (
    installationId: number,
    accountId?: number,
    allowSuspended?: boolean,
  ) => Promise<unknown>;
  updateInstallationStatus: (
    installationId: number,
    status: "SUSPENDED" | "DELETED",
    accountId?: number,
  ) => Promise<unknown>;
};

const defaultDependencies: WebhookDependencies = {
  synchronizeInstallation: synchronizeKnownInstallation,
  updateInstallationStatus: updateKnownInstallationStatus,
};

function parsePositiveSafeInteger(value: unknown): number | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    return value;
  if (typeof value === "string" && /^[1-9]\d{0,15}$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return null;
}

export async function processGitHubWebhookEvent(
  event: string | undefined,
  payload: GitHubWebhookPayload,
  dependencies: WebhookDependencies = defaultDependencies,
): Promise<void> {
  if (event !== "installation" && event !== "installation_repositories") {
    console.info("Ignoring unsupported GitHub webhook event", {
      event: event ?? "unknown",
    });
    return;
  }

  const installationId = parsePositiveSafeInteger(payload.installation?.id);
  const accountId = parsePositiveSafeInteger(payload.installation?.account?.id);
  if (!installationId) {
    console.warn("Ignoring GitHub webhook with an invalid installation ID", {
      event,
    });
    return;
  }

  const action = typeof payload.action === "string" ? payload.action : "";
  if (event === "installation") {
    switch (action) {
      case "created":
      case "new_permissions_accepted":
        await dependencies.synchronizeInstallation(
          installationId,
          accountId ?? undefined,
        );
        return;
      case "unsuspend":
        await dependencies.synchronizeInstallation(
          installationId,
          accountId ?? undefined,
          true,
        );
        return;
      case "deleted":
        await dependencies.updateInstallationStatus(
          installationId,
          "DELETED",
          accountId ?? undefined,
        );
        return;
      case "suspend":
      case "suspended":
        await dependencies.updateInstallationStatus(
          installationId,
          "SUSPENDED",
          accountId ?? undefined,
        );
        return;
      default:
        console.info("Ignoring unsupported GitHub installation action", {
          action,
        });
        return;
    }
  }

  if (action === "added" || action === "removed") {
    // Reconcile from GitHub's current installation API instead of trusting the
    // event's repository list. Replaying the same event is therefore idempotent.
    await dependencies.synchronizeInstallation(
      installationId,
      accountId ?? undefined,
    );
    return;
  }

  console.info("Ignoring unsupported GitHub repository installation action", {
    action,
  });
}
