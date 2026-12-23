import { withConversationLock } from "@repo/db";
import { killSandbox } from "../sandbox.client";
import type { PreparedSandbox } from "./prepareReservedSandbox";


export async function failSandboxPreparation(
  conversationId: string,
  preparationId: string,
  prepared?: PreparedSandbox
) {

  const sandboxIdToKill = await withConversationLock(
    conversationId,
    async (tx) => {

      // 1. Release only our own preparation reservation.

      await tx.sandboxSession.updateMany({
        where: {
          conversationId,
          preparationId,
          status: "CREATING",
        },

        data: {
          status: "FAILED",
          preparationId: null,
        },
      });


      // 2. Never kill a reused sandbox here.

      if (!prepared?.created) {
        return null;
      }


      // 3. Check whether the sandbox was already published.

      const session = await tx.sandboxSession.findUnique({
        where: {
          sandboxId: prepared.sandboxId,
        },

        select: {
          id: true,
        },
      });


      return session ? null : prepared.sandboxId;
    }
  );


  // 4. Kill the unused sandbox outside the transaction.

  if (sandboxIdToKill) {
    await killSandbox(sandboxIdToKill);
  }
}