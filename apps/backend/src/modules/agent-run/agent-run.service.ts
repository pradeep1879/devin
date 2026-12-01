
import { prisma } from "../../infra/database/client.ts";
import type { CreateAgentRunInput } from "./agent-run.validation.ts";

export async function createAgentRun(
  userId: string,
  projectId: string,
  input: CreateAgentRunInput,
) {
  // Verify project ownership
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
  });

  if (!project) {
    throw new Error("Project not found");
  }

  // Create AgentRun
  const agentRun = await prisma.agentRun.create({
    data: {
      task: input.task,
      projectId: project.id,
      status: "QUEUED",
    },
  });

  return agentRun;
}


