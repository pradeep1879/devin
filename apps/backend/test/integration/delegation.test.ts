import { afterAll, expect, mock, test } from "bun:test";
import { QueueEvents } from "bullmq";
import { finishChildExecution } from "../../../agent/src/orchestration/child-execution.repository.ts";
import { prisma } from "../../src/infra/database/client.ts";
import { dispatchOutboxBatch } from "../../src/background/outbox/outbox-dispatcher.ts";
import {
  recoverInterruptedExecution,
  runExecutionMaintenance,
} from "../../../agent/src/execution/execution-recovery.service.ts";
import { createAgentExecutionQueue } from "../../src/infra/queues/agent-execution.queue.ts";
import {
  claimAgentExecution,
  renewExecutionLease,
} from "../../../agent/src/execution/execution.service.ts";
import { createRunForMessage } from "../../src/modules/runs/run.service.ts";
import { getRunConfiguration } from "../../src/modules/runs/run.policy.ts";
import type { callAgentModel } from "../../../agent/src/lib/openrouter.ts";

// the worker uses the real queue name, so require dedicated test services.
const enabled =
  process.env.RUN_DISPOSABLE_DB_TESTS === "1" &&
  Boolean(process.env.CONVERSATION_TEST_DATABASE_URL) &&
  process.env.CONVERSATION_TEST_DATABASE_URL === process.env.DATABASE_URL &&
  Boolean(process.env.DELEGATION_TEST_REDIS_URL) &&
  process.env.DELEGATION_TEST_REDIS_URL === process.env.QUEUE_REDIS_URL;
const integrationTest = enabled ? test : test.skip;

afterAll(async () => {
  if (enabled) await prisma.$disconnect();
});

integrationTest(
  "delegation resumes each parent once after completion, failure, or lease expiry",
  async () => {
    type ModelInput = Parameters<typeof callAgentModel>[0] & {
      tools: ReadonlyArray<{
        name: string;
        parameters?: Record<string, unknown>;
      }>;
    };
    let excludedDefinitionId: string;
    let leafHandled = false;
    mock.module("../../../agent/src/lib/openrouter.ts", () => ({
      callAgentModel: async ({ model, input, tools }: ModelInput) => {
        const [rawDepth, rawLimit, leafStatus] = model.split("/");
        const depth = Number(rawDepth);
        const limit = Number(rawLimit);
        const results = input.filter(
          (item) => item.type === "function_call_output",
        );
        const [result] = results;
        const tool = tools.find(({ name }) => name === "delegate_task");
        const canDelegate = depth < limit;
        expect(Boolean(tool)).toBe(canDelegate);
        if (depth > 0) {
          expect(tools.some(({ name }) => name === "bash")).toBe(false);
          expect(input[0]).toEqual({
            role: "user",
            content: `Review at depth ${depth}.`,
          });
        }

        if (result) {
          expect(results).toHaveLength(1);
          expect(result.callId).toBe(`review-${depth}`);
          if (typeof result.output !== "string")
            throw new Error("Expected a text tool result");
          const status =
            depth === limit
              ? "blocked"
              : depth + 1 === limit
                ? leafStatus
                : "completed";
          expect(JSON.parse(result.output)).toMatchObject({ status });
        }

        // ask for one extra child at depth four even though the tool is hidden.
        if (result || (!canDelegate && limit < 4)) {
          if (depth === limit) {
            leafHandled = true;
            if (leafStatus === "failed")
              throw new Error("Simulated child failure");
          }
          return {
            id: `test-response-${depth}`,
            usage: {
              inputTokens: 17,
              outputTokens: 4,
              inputTokensDetails: { cachedTokens: 2 },
              cost: 0,
            },
            output: [
              {
                type: "message",
                content: [
                  { type: "output_text", text: `Finished depth ${depth}.` },
                ],
              },
            ],
          };
        }

        const properties = tool?.parameters?.properties as
          { childDefinitionId: { enum: string[] } } | undefined;
        const childDefinitionId =
          properties?.childDefinitionId.enum[0] ?? excludedDefinitionId;
        return {
          output: [
            {
              type: "function_call",
              name: "delegate_task",
              callId: `review-${depth}`,
              status: "completed",
              arguments: JSON.stringify({
                childDefinitionId,
                title: "Review login",
                instructions: `Review at depth ${depth + 1}.`,
              }),
            },
          ],
        };
      },
    }));

    const { startExecutionWorker, stopExecutionWorker } =
      await import("../../../agent/src/workers/execution-worker.ts");
    const { processExecutionJob } =
      await import("../../../agent/src/workers/execution-processor.ts");
    const runtime = await startExecutionWorker();
    const queue = createAgentExecutionQueue(runtime.connection);
    const events = new QueueEvents(queue.name, {
      connection: runtime.connection,
    });
    try {
      await events.waitUntilReady();

      async function dispatchAndWait(
        executionId: string,
      ): Promise<Awaited<ReturnType<typeof processExecutionJob>>> {
        expect(await dispatchOutboxBatch({ queue })).toMatchObject({
          published: 1,
          errors: 0,
        });
        const job = await queue.getJob(executionId);
        if (!job) throw new Error("Dispatcher did not create the expected job");
        return job.waitUntilFinished(events, 5_000);
      }

      async function recoverExpiredChild(
        executionId: string,
        parentId: string,
        concurrent: boolean,
      ) {
        await runtime.worker.pause();
        try {
          expect(await dispatchOutboxBatch({ queue })).toMatchObject({
            published: 1,
            errors: 0,
          });
          const workerId = "disconnected-child-worker";
          const lease = await claimAgentExecution({ executionId, workerId });
          if (!lease.claimed)
            throw new Error("Could not claim the child to simulate a crash");
          expect(
            await renewExecutionLease({
              executionId,
              workerId: "different-worker",
              leaseToken: lease.leaseToken,
            }),
          ).toEqual({ renewed: false, reason: "LEASE_LOST" });
          expect(
            await renewExecutionLease({
              executionId,
              workerId,
              leaseToken: lease.leaseToken,
            }),
          ).toMatchObject({ renewed: true });
          expect(await recoverInterruptedExecution(executionId)).toEqual({
            status: "skipped",
          });

          await prisma.agentExecution.update({
            where: { id: executionId },
            data: { leaseExpiresAt: new Date(0) },
          });

          let resumeExecutionId: string | undefined;
          if (concurrent) {
            const [first, second] = await Promise.all([
              recoverInterruptedExecution(executionId),
              recoverInterruptedExecution(executionId),
            ]);
            expect([first.status, second.status].sort()).toEqual([
              "child_recovered",
              "skipped",
            ]);
            const recovered =
              first.status === "child_recovered" ? first : second;
            if (recovered.status === "child_recovered")
              resumeExecutionId = recovered.resumeExecutionId;
          } else {
            const parent = await prisma.agentExecution.findUniqueOrThrow({
              where: { id: parentId },
            });
            const controller = new AbortController();
            const maintenance = runExecutionMaintenance({
              signal: controller.signal,
              cleanupExpiredSandbox: async () => {
                throw new Error("Unexpected sandbox cleanup");
              },
            });
            try {
              const deadline = Date.now() + 2_000;
              while (!resumeExecutionId && Date.now() < deadline) {
                const pending = await prisma.agentExecution.findFirst({
                  where: { taskId: parent.taskId, status: "QUEUED" },
                  select: { id: true },
                });
                resumeExecutionId = pending?.id;
                if (!resumeExecutionId) await Bun.sleep(10);
              }
            } finally {
              controller.abort();
              await maintenance;
            }
          }
          if (!resumeExecutionId)
            throw new Error("Expired child did not queue its parent");

          await expect(
            finishChildExecution({
              executionId,
              workerId,
              leaseToken: lease.leaseToken,
              result: {
                status: "completed",
                summary: "Late result from the expired worker.",
              },
            }),
          ).rejects.toThrow("Child execution lease is no longer active");
          expect(
            await prisma.agentExecution.findUniqueOrThrow({
              where: { id: executionId },
            }),
          ).toMatchObject({
            status: "FAILED",
            errorCode: "EXECUTION_INTERRUPTED",
            leaseToken: BigInt(lease.leaseToken) + 1n,
            leaseExpiresAt: null,
          });
          expect(await recoverInterruptedExecution(executionId)).toEqual({
            status: "skipped",
          });
          expect(
            await prisma.agentCommunication.count({
              where: { senderExecutionId: executionId, type: "RESULT" },
            }),
          ).toBe(1);
          expect(
            await prisma.outboxEvent.count({
              where: { aggregateId: resumeExecutionId },
            }),
          ).toBe(1);

          return { status: "child_finished" as const, resumeExecutionId };
        } finally {
          runtime.worker.resume();
        }
      }

      const scenarios = [
        [1, "completed"],
        [1, "failed"],
        [4, "completed"],
        [4, "failed"],
        [4, "expired_race"],
        [2, "expired_scan"],
      ] as const;
      for (const [maxDepth, outcome] of scenarios) {
        leafHandled = false;
        const expired =
          outcome === "expired_race" || outcome === "expired_scan";
        const status = expired ? "failed" : outcome;
        const user = await prisma.user.create({
          data: {
            name: "Test owner",
            email: `${crypto.randomUUID()}@example.test`,
          },
        });
        const project = await prisma.project.create({
          data: { name: "Test project", source: "EMPTY", userId: user.id },
        });
        const conversation = await prisma.conversation.create({
          data: { title: "Delegation test", projectId: project.id },
        });
        const fixtureId = crypto.randomUUID();
        const excludedDefinition = await prisma.agentDefinition.create({
          data: {
            name: `excluded-${fixtureId}`,
            model: `${maxDepth + 1}/${maxDepth}/${status}`,
            systemPrompt: "This definition should never execute.",
          },
        });
        excludedDefinitionId = excludedDefinition.id;
        let definitionId = excludedDefinitionId;
        for (let depth = maxDepth; depth >= 0; depth--) {
          const definition = await prisma.agentDefinition.create({
            data: {
              name: `reviewer-${fixtureId}-${depth}`,
              model: `${depth}/${maxDepth}/${status}`,
              systemPrompt: "Review the supplied context.",
              canDelegate: true,
              allowedChildDefinitions: { connect: { id: definitionId } },
            },
          });
          definitionId = definition.id;
        }
        const root = await createRunForMessage(
          user.id,
          conversation.id,
          { clientMessageId: crypto.randomUUID(), text: "Plan login." },
          prisma,
          {
            ...getRunConfiguration({ RUN_MAX_DEPTH: String(maxDepth) }),
            mainAgentDefinitionId: definitionId,
          },
        );

        const originalExecutions = [root.executionId];
        let executionId = root.executionId;
        for (let depth = 0; depth < maxDepth; depth++) {
          const waiting = await dispatchAndWait(executionId);
          if (waiting.status !== "waiting_for_child")
            throw new Error(`Agent at depth ${depth} did not yield`);
          expect(
            await prisma.agentExecution.count({
              where: { runId: root.run.id, status: "WAITING" },
            }),
          ).toBe(depth + 1);
          executionId = waiting.childExecutionId;
          originalExecutions.push(executionId);
        }

        for (let depth = maxDepth; depth > 0; depth--) {
          const parentId = originalExecutions[depth - 1]!;
          const childResult =
            expired && depth === maxDepth
              ? await recoverExpiredChild(
                  executionId,
                  parentId,
                  outcome === "expired_race",
                )
              : await dispatchAndWait(executionId);
          if (childResult.status !== "child_finished")
            throw new Error(`Agent at depth ${depth} did not report a result`);
          const child = await prisma.agentExecution.findUniqueOrThrow({
            where: { id: executionId },
          });
          expect(child).toMatchObject({
            status: depth === maxDepth ? status.toUpperCase() : "COMPLETED",
            parentExecutionId: parentId,
            workspaceId: null,
          });
          const parent = await prisma.agentExecution.findUniqueOrThrow({
            where: { id: parentId },
          });
          expect(parent.status).toBe("INTERRUPTED");
          expect(
            await prisma.agentExecution.findUniqueOrThrow({
              where: { id: childResult.resumeExecutionId },
            }),
          ).toMatchObject({
            taskId: parent.taskId,
            agentInstanceId: parent.agentInstanceId,
            parentExecutionId: parent.parentExecutionId,
            attemptNumber: 2,
            status: "QUEUED",
          });
          // a redelivered child must not queue a second parent attempt.
          expect(
            await processExecutionJob(
              {
                name: "execute",
                data: { version: 1, executionId },
              },
              runtime.workerId,
            ),
          ).toEqual({ status: "skipped" });
          executionId = childResult.resumeExecutionId;
        }

        const resumed = await dispatchAndWait(executionId);
        expect(resumed.status).toBe("completed");
        expect(
          await prisma.modelInvocation.findFirst({
            where: { executionId, purpose: "AGENT_STEP", status: "COMPLETED" },
          }),
        ).toMatchObject({
          providerRequestId: "test-response-0",
          inputTokens: 17n,
          outputTokens: 4n,
          cachedInputTokens: 2n,
        });
        expect(leafHandled).toBe(!expired);
        expect(
          await prisma.agentRun.findUniqueOrThrow({
            where: { id: root.run.id },
          }),
        ).toMatchObject({ status: "COMPLETED", id: root.run.id });
        expect(
          await prisma.agentTask.count({ where: { runId: root.run.id } }),
        ).toBe(maxDepth + 1);
        expect(
          await prisma.agentExecution.count({ where: { runId: root.run.id } }),
        ).toBe(2 * maxDepth + 1);
        expect(
          await prisma.agentCommunication.count({
            where: { runId: root.run.id, type: "RESULT" },
          }),
        ).toBe(maxDepth);
        expect(
          await prisma.agentMessage.count({
            where: {
              execution: { runId: root.run.id },
              kind: "DELEGATION_RESULT",
            },
          }),
        ).toBe(maxDepth);
        expect(
          await prisma.toolExecution.count({
            where: { execution: { runId: root.run.id }, status: "COMPLETED" },
          }),
        ).toBe(status === "failed" ? maxDepth - 1 : maxDepth);
        expect(await dispatchOutboxBatch({ queue })).toMatchObject({
          claimed: 0,
        });
      }
    } finally {
      await events.close();
      await queue.close();
      await stopExecutionWorker(runtime);
    }
  },
  20_000,
);
