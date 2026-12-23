import { withConversationLock } from "@repo/db";
import { ApiError } from "../../../shared/errors/application-error";
import type { reserveSandboxPreparation } from "./reserveSandboxPreparation";

type SandboxReservation = Awaited<ReturnType<typeof reserveSandboxPreparation>>;

export async function completeSandboxPreparation(
  conversationId: string,
  runId: string,
  reservation: SandboxReservation,
  sandboxId: string
) {
  await withConversationLock(
    conversationId,
    async (tx) => {

      const now = new Date();

      const { count } = await tx.sandboxSession.updateMany({
        where: {
          // verify preparation ownership.
          conversationId,
          status: "CREATING",
          preparationId: reservation.preparationId,
          sandboxId: reservation.reusableSandboxId,

          //verify the conversation and checkpoint.
          conversation: {
            activeRunId: runId,
            branchName: reservation.branchName,
            currentCommit: reservation.currentCommit,
            storageKey: reservation.storageKey,

            //verify the active agent run.
            activeRun: {
              conversationId,
              status: "RUNNING",
              startedAt: { not: null },
              finishedAt: null,
              cancelRequestedAt: null,
              leaseExpiresAt: { gt: now },
            },
          },
        },


        //publish the prepared sandbox.
        data: {
          sandboxId,
          status: "RUNNING",
          preparationId: null,
          lastActivityAt: now,
        },
      });


      //reject stale preparation.
      if (count !== 1) {
        throw new ApiError(
          409,
          "Sandbox preparation is no longer valid"
        );
      }
    }
  );
}