import type Sandbox from "e2b";
import { generateInstallationToken } from "../../infra/github/github-client.ts";
import { prisma } from "../../infra/database/client.ts";
import { cloneRepository, createSandbox } from "../sandbox/sandbox.service.ts";
import { startAgentExecution } from "./agent-connection.ts";


export async function executeAgentRun(agentRunId: string) {
  const agentRun = await prisma.agentRun.findUnique({
    where: { id: agentRunId },
    include: {
      project: {
        include: {
          githubRepository: {
            include: {
              installation: {
                select: {
                  installationId: true,
                  status: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!agentRun) {
    throw new Error("AgentRun not found");
  }

  if (agentRun.status !== "QUEUED") {
    throw new Error("AgentRun is not in QUEUED state");
  }

  if (
    agentRun.project.source !== "GITHUB" ||
    !agentRun.project.githubRepository
  ) {
    throw new Error("AgentRun must belong to a GitHub project");
  }

  await prisma.agentRun.update({
    where: { id: agentRunId },
    data: {
      status: "STARTING",
      error: null,
    },
  });

  let sandbox: Sandbox | null = null;

  try {
    const repository = agentRun.project.githubRepository;

    if (repository.installation.status !== "ACTIVE") {
      throw new Error("GitHub installation is not active");
    }

    const installationId = Number(
      repository.installation.installationId,
    );

    if (!Number.isSafeInteger(installationId)) {
      throw new Error("Invalid GitHub installation ID");
    }

    const token = await generateInstallationToken(installationId);

    const branch =
      agentRun.project.githubBranch ?? repository.defaultBranch;

    if (!branch) {
      throw new Error("Repository default branch not found");
    }

    sandbox = await createSandbox();

    await prisma.agentRun.update({
      where: { id: agentRunId },
      data: { sandboxId: sandbox.sandboxId },
    });

    await cloneRepository(
      sandbox,
      repository.cloneUrl,
      branch,
      token,
    );

    await prisma.agentRun.update({
      where: { id: agentRunId },
      data: {
        status: "RUNNING",
      },
    });

    await startAgentExecution({
      agentRunId,
      task: agentRun.task,
      sandboxId: sandbox.sandboxId,
    });

    const result = await sandbox.commands.run(
      "pwd && ls -la",
      {
        cwd: "/home/user/workspace",
      },
    );

    console.log("Workspace:", result.stdout);




    console.log("Cloned repository files:", result.stdout);

    // Next: Start the agent loop.
  } catch (error) {
    if (sandbox) {
      try {
        await sandbox.kill();
      } catch (cleanupError) {
        console.error("Sandbox cleanup failed:", cleanupError);
      }
    }

    await prisma.agentRun.update({
      where: { id: agentRunId },
      data: {
        status: "FAILED",
        error:
          error instanceof Error
            ? error.message
            : "AgentRun execution failed",
      },
    });

    throw error;
  }
}
