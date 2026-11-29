import axios from "axios";
import { env } from "../../config/env";

export async function startAgentExecution(payload: {
  agentRunId: string;
  task: string;
  sandboxId: string;
}) {
  console.log("hi there from strtAGent", env.agentUrl, env.agentSecret)
  const response = await axios.post(
    `${env.agentUrl}/api/execute`,
    payload,
    {
      headers: {
        Authorization: `Bearer ${env.agentSecret}`,
      },
    },
  );
  console.log("hi there from below of startAGentExecution")
  return response.data;
}