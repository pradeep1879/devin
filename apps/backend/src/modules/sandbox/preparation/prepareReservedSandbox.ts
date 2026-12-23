import { SandboxNotFoundError } from "e2b";
import { connectToSandbox, createSandbox, extendSandboxTimeout, killSandbox, restoreSandboxWorkspace } from "../sandbox.client";
import type { reserveSandboxPreparation } from "./reserveSandboxPreparation";


type SandboxReservation = Awaited<ReturnType<typeof reserveSandboxPreparation>>;


export async function prepareReservedSandbox(
  reservation: SandboxReservation
) {
  const { reusableSandboxId, storageKey, branchName, currentCommit, } = reservation;


  // reuse or resume an existing sandbox.

  if (reusableSandboxId) {
    try {
      const sandbox = await connectToSandbox(
        reusableSandboxId
      );

      await extendSandboxTimeout(sandbox);

      return {
        sandboxId: sandbox.sandboxId,
        created: false,
      };

    } catch (error) {
      if (!(error instanceof SandboxNotFoundError)) {
        throw error;
      }
    }
  }


  // create a new sandbox.

  const sandbox = await createSandbox();


  // restore the saved Git workspace.

  try {
    await restoreSandboxWorkspace(
      sandbox,
      storageKey,
      branchName,
      currentCommit
    );

    return {
      sandboxId: sandbox.sandboxId,
      created: true,
    };

  } catch (error) {

    // clean up the newly created sandbox.

    await killSandbox(sandbox.sandboxId)
      .catch(console.error);

    throw error;
  }
}

export type PreparedSandbox = Awaited<ReturnType<typeof prepareReservedSandbox>>;