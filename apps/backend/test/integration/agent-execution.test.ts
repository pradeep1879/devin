import { afterAll, expect, mock, test } from "bun:test";
import { QueueEvents } from "bullmq";

import { completeAgentExecution } from "../../../agent/src/execution/execution.service.ts";
import type { callAgentModel } from "../../../agent/src/lib/openrouter.ts";
import { dispatchOutboxBatch } from "../../src/background/outbox/outbox-dispatcher.ts";
import { prisma } from "../../src/infra/database/client.ts";
import { createAgentExecutionQueue } from "../../src/infra/queues/agent-execution.queue.ts";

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
  "authenticated submission publishes a job and Backend reads the Agent’s completion and failure",
  async () => {
    const { callAgentModel: realCallAgentModel } =
      await import("../../../agent/src/lib/openrouter.ts");
    const { app } = await import("../../src/app.ts");
    const { env } = await import("../../src/config/env.ts");
    const { startExecutionWorker, stopExecutionWorker } =
      await import("../../../agent/src/workers/execution-worker.ts");
    const previousDefinition = process.env.MAIN_AGENT_DEFINITION_ID;

    let failModel = false;
    mock.module("../../../agent/src/lib/openrouter.ts", () => ({
      callAgentModel: async ({
        input,
      }: Parameters<typeof callAgentModel>[0]) => {
        if (failModel) throw new Error("Simulated model failure");
        const result = input.find(
          (item) => item.type === "function_call_output",
        );
        if (result) {
          expect(result.output).toContain('"status":"saved"');
          return {
            output: [
              {
                type: "message",
                content: [
                  { type: "output_text", text: "Saved the test note." },
                ],
              },
            ],
          };
        }
        return {
          output: [
            {
              type: "function_call",
              callId: "remember-regression",
              name: "remember_note",
              status: "completed",
              arguments: JSON.stringify({
                key: "test-convention",
                kind: "FACT",
                content: "Use the existing runner.",
              }),
            },
          ],
        };
      },
    }));

    const server = app.listen(0, "127.0.0.1");
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
      });
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Backend server did not bind");
      const backendUrl = `http://127.0.0.1:${address.port}`;
      const signup = await fetch(`${backendUrl}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: env.clientUrl },
        body: JSON.stringify({
          name: "Execution test user",
          email: `${crypto.randomUUID()}@example.test`,
          password: "Test-password-123!",
        }),
      });
      expect(signup.ok).toBe(true);
      const { user } = (await signup.json()) as { user: { id: string } };
      const headers = {
        cookie: signup.headers
          .getSetCookie()
          .map((value) => value.split(";")[0])
          .join("; "),
        "content-type": "application/json",
      };
      const project = await prisma.project.create({
        data: { userId: user.id, name: "Execution test", source: "EMPTY" },
      });
      const conversation = await prisma.conversation.create({
        data: { projectId: project.id, title: "Execution test" },
      });
      const definition = await prisma.agentDefinition.create({
        data: {
          name: `execution-${crypto.randomUUID()}`,
          model: "test/execution",
          systemPrompt: "Save a note.",
        },
      });
      process.env.MAIN_AGENT_DEFINITION_ID = definition.id;

      const messagesUrl = `${backendUrl}/api/v1/conversations/${conversation.id}/messages`;
      async function submit(text: string) {
        const response = await fetch(messagesUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({ text, clientMessageId: crypto.randomUUID() }),
        });
        expect(response.status).toBe(202);
        const { data } = (await response.json()) as {
          data: { executionId: string; run: { id: string } };
        };
        return data;
      }
      const { executionId, run } = await submit("Save a test note.");
      expect(
        await prisma.outboxEvent.findFirst({
          where: { aggregateId: executionId },
        }),
      ).toMatchObject({
        status: "PENDING",
        payload: { version: 1, executionId },
      });

      const retired = await fetch(
        `${backendUrl}/api/v1/internal/executions/${executionId}/claim`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${env.agentSecret}` },
        },
      );
      expect(retired.status).toBe(404);

      const runtime = await startExecutionWorker();
      const queue = createAgentExecutionQueue(runtime.connection);
      const events = new QueueEvents(queue.name, {
        connection: runtime.connection,
      });
      try {
        await events.waitUntilReady();
        async function dispatch(executionId: string) {
          expect(await dispatchOutboxBatch({ queue })).toMatchObject({
            published: 1,
            errors: 0,
          });
          const job = await queue.getJob(executionId);
          if (!job)
            throw new Error("Dispatcher did not publish the test execution");
          return job;
        }

        const result = await (
          await dispatch(executionId)
        ).waitUntilFinished(events, 5_000);
        expect(result).toMatchObject({ status: "completed" });

        const execution = await prisma.agentExecution.findUniqueOrThrow({
          where: { id: executionId },
        });
        expect(execution).toMatchObject({
          status: "COMPLETED",
          workerId: runtime.workerId,
          leaseExpiresAt: null,
        });
        expect(
          await completeAgentExecution({
            executionId,
            workerId: runtime.workerId,
            leaseToken: execution.leaseToken.toString(),
            reply: "Saved the test note.",
          }),
        ).toMatchObject({
          completed: true,
          replayed: true,
          finalMessageId: result.finalMessageId,
        });
        expect(
          await prisma.agentMemory.findFirst({
            where: { sourceExecutionId: executionId },
          }),
        ).toMatchObject({ key: "test-convention", status: "ACTIVE" });
        expect(
          await prisma.toolExecution.findFirst({ where: { executionId } }),
        ).toMatchObject({
          toolName: "remember_note",
          status: "COMPLETED",
          result: { status: "saved" },
        });

        const runResponse = await fetch(`${backendUrl}/api/v1/runs/${run.id}`, {
          headers,
        });
        expect(runResponse.status).toBe(200);
        expect(await runResponse.json()).toMatchObject({
          data: { status: "COMPLETED", finalMessageId: result.finalMessageId },
        });
        const messages = await fetch(messagesUrl, { headers });
        expect(messages.status).toBe(200);
        expect(await messages.json()).toMatchObject({
          data: [
            { role: "ASSISTANT", content: { text: "Saved the test note." } },
            { role: "USER", content: { text: "Save a test note." } },
          ],
        });

        failModel = true;
        const next = await submit("Fail the next turn.");
        const failingJob = await dispatch(next.executionId);
        await expect(
          failingJob.waitUntilFinished(events, 5_000),
        ).rejects.toThrow("Simulated model failure");
        const failedRun = await fetch(
          `${backendUrl}/api/v1/runs/${next.run.id}`,
          { headers },
        );
        expect(await failedRun.json()).toMatchObject({
          data: {
            status: "FAILED",
            errorCode: "EXECUTION_FAILED",
            finalMessageId: null,
          },
        });
        expect(
          await prisma.modelInvocation.findFirst({
            where: { executionId: next.executionId },
          }),
        ).toMatchObject({ status: "FAILED", error: "Model request failed" });
      } finally {
        await events.close();
        await queue.close();
        await stopExecutionWorker(runtime);
      }
    } finally {
      mock.module("../../../agent/src/lib/openrouter.ts", () => ({
        callAgentModel: realCallAgentModel,
      }));
      if (previousDefinition === undefined)
        delete process.env.MAIN_AGENT_DEFINITION_ID;
      else process.env.MAIN_AGENT_DEFINITION_ID = previousDefinition;
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
  15_000,
);
