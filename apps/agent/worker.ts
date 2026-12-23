import { runAgentLoop } from "./src/agent-loop/runAgentLoop";
import { createProcessAgentRun } from "./src/agent-run/processAgentRun";
import { startAgentWorker } from "./src/worker/agent.worker";

const processAgentRun = createProcessAgentRun(runAgentLoop);

await startAgentWorker(processAgentRun);