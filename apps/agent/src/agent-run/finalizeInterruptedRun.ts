  import { withConversationLock } from "@repo/db";
import type { AgentRunJobData } from "@repo/redis";
import { OpenRouterFailure } from "../llm/openRouterFailure";


type Interruption =
  | {
      source: "worker";
      error: unknown;
      runSignal: AbortSignal;
    }
  | {
      source: "recovery";
    };


type Outcome = "FAILED" | "CANCELLED" | "SKIPPED";


// prevent raw provider errors and credentials
// from being stored in the database.
function failureMessage(
  interruption: Interruption
): string {

  if (interruption.source === "recovery") {
    return "Agent lease expired";
  }

  const { error } = interruption;
  if (error instanceof OpenRouterFailure) {
    return error.message;
  }

  if (error instanceof Error) {

    switch (error.message) {

      case "SANDBOX_LOST":
        return "Sandbox is no longer available";

      case "SANDBOX_HEARTBEAT_TIMEOUT":
        return "Sandbox heartbeat timed out";

      case "STALE_REPLY":
        return "Agent reply no longer matches the conversation";
    }

    if (error.name === "SandboxRequestError") {
      return "Sandbox request failed";
    }
  }

  return "Agent execution failed";
}


export async function finalizeInterruptedRun(
  { runId, conversationId }: AgentRunJobData,
  interruption: Interruption,
): Promise<Outcome> {

  if (!runId || !conversationId) {
    throw new Error("Missing agent run IDs");
  }

  try {
    return await withConversationLock<Outcome>(conversationId, async (tx) => {
        //define active run conditions
        const activeRun = {
          id: runId,
          conversationId,

          conversation: {
            activeRunId: runId,
          },

          status: "RUNNING" as const,
          finishedAt: null,
        };


        //fetch the current run

        const run = await tx.agentRun.findFirst({
          where: activeRun,

          select: {
            startedAt: true,
            cancelRequestedAt: true,
          },
        });

        if (!run) return "SKIPPED";


        //check whether the worker lost ownership

        if(interruption.source === "worker") {
          const reason = interruption.runSignal.reason;

          if(!run.startedAt ||reason?.message === "LEASE_LOST") {
            return "SKIPPED";
          }
        }


        //decide the final status

        const cancelled = run.cancelRequestedAt !== null;
        const status = cancelled ? "CANCELLED" : "FAILED";
        const error = cancelled ? null : failureMessage(interruption);
        const finishedAt = new Date();

        //update AgentRun and verify the lease

        const { count } = await tx.agentRun.updateMany({
          where: {
            ...activeRun,

            cancelRequestedAt: run.cancelRequestedAt,

            leaseExpiresAt:
              interruption.source === "worker" ? { gt: finishedAt } : { lte: finishedAt },
          },

          data: {
            status,
            error,
            finishedAt,
            leaseExpiresAt: null,
          },
        });

        if (count !== 1) {
          return "SKIPPED";
        }


        //update unfinished main agent and subagents

        await tx.agentInstance.updateMany({
          where: {
            runId,

            status: {
              in: ["QUEUED", "RUNNING"],
            },

            finishedAt: null,
          },

          data: {
            status,
            error,
            finishedAt,
          },
        });


        //prevent reuse of an interrupted sandbox

        await tx.sandboxSession.updateMany({
          where: {
            conversationId,

            status: {
              in: ["CREATING", "RUNNING", "PAUSED"],
            },
          },

          data: {
            status: "FAILED",
            preparationId: null
          },
        });


        //release the conversation

        await tx.conversation.update({
          where: {
            id: conversationId,
            activeRunId: runId,
          },

          data: {
            activeRunId: null,
          },
        });


        return status;
      }
    );

  } catch (error) {

    if(error instanceof Error && error.message === "Conversation not found") {
      return "SKIPPED";
    }

    throw error;
  }
}