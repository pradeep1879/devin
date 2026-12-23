import type { AgentRunJobData } from "@repo/redis";
import { post } from "../axios/axios-requests";
import { checkpointSchema, successSchema, workspaceSchema } from './sandbox.validation'



export async function prepareSandbox(run: AgentRunJobData,signal: AbortSignal){
  const data = await post("/prepare", run, signal);

  return workspaceSchema.parse(data);
}


export async function touchSandbox(run: AgentRunJobData,signal: AbortSignal){
  const data = await post("/heartbeat", run, signal);

  successSchema.parse(data);
}


export async function saveSandboxWorkspace(run: AgentRunJobData,signal: AbortSignal){
  const data = await post("/checkpoint", run, signal);

  return checkpointSchema.parse(data).result;
}



export async function releaseSandbox(run: AgentRunJobData,signal: AbortSignal){
  const data = await post("/release", run, signal);

  successSchema.parse(data);
}