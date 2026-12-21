import type { AgentRunJobData } from "@repo/redis";

import { finalizeInterruptedRun } from "../agent-run/finalizeInterruptedRun";


export const recoverExpiredRun = async (
  data: AgentRunJobData
): Promise<boolean> => {

  const outcome = await finalizeInterruptedRun(
    data,
    {
      source: "recovery",
    }
  );

  return outcome !== "SKIPPED";
};