import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "../../infra/database/client";
import { syncInstallationRepositories } from "./github-service";
import { env } from "../../config/env";

export function verifyWebhookSignature(
  rawBody: Buffer,
  signature: string | undefined
): boolean {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }

  const expected = createHmac(
    "sha256",
    env.githubWebhookSecret
  )
    .update(rawBody)
    .digest();

  const received = Buffer.from(signature.slice(7), "hex");

  return timingSafeEqual(expected, received);
}



type GitHubWebhookPayload = {
  action?: string;
  installation?: {
    id?: number;
    account?: {
      id?: number;
    };
  };
};

export async function handleGitHubWebhook(
  event: string | undefined,
  payload: GitHubWebhookPayload
) {
  if(event !== "installation" && event !== "installation_repositories"){
    return;
  }

  const installationId = payload.installation?.id;
  const action = payload.action;

  if(typeof installationId !== "number" || !Number.isSafeInteger(installationId) || installationId <= 0){
    return;
  }

  const installation =
    await prisma.githubInstallation.findUnique({
      where: {
        installationId: BigInt(installationId),
      },
    });

  if (!installation || installation.status === "DELETED") {
    return;
  }

  const accountId = payload.installation?.account?.id;

  if (
    accountId !== undefined &&
    (!Number.isSafeInteger(accountId) ||
      BigInt(accountId) !== installation.accountId)
  ) {
    return;
  }

  if(event === "installation_repositories"){
    if((action === "added" || action === "removed") && installation.status === "ACTIVE"){
      await syncInstallationRepositories(installationId);
    }

    return;
  }

  switch (action) {
    case "deleted":
    case "suspend": {
      const status =
        action === "deleted" ? "DELETED" : "SUSPENDED";

      await prisma.$transaction(async (tx) => {
        await tx.githubInstallation.update({
          where: {
            id: installation.id,
          },
          data: {
            status,
          },
        });

        await tx.githubRepository.updateMany({
          where: {
            githubInstallationId: installation.id,
          },
          data: {
            isAccessible: false,
          },
        });
      });

      break;
    }

    case "unsuspend": {
      await prisma.githubInstallation.update({
        where: {
          id: installation.id,
        },
        data: {
          status: "ACTIVE",
        },
      });

      await syncInstallationRepositories(installationId);
      break;
    }

    case "created":
    case "new_permissions_accepted": {
      if (installation.status === "ACTIVE") {
        await syncInstallationRepositories(installationId);
      }

      break;
    }
  }
}