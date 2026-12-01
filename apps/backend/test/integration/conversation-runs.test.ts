import { afterAll, expect, test } from "bun:test";
import { prisma } from "../../src/infra/database/client.ts";
import {
  getConversationById,
  listConversationMessages,
} from "../../src/modules/conversations/conversation.service.ts";
import { getRunConfiguration } from "../../src/modules/runs/run.policy.ts";
import {
  createRunForMessage,
  getRun,
} from "../../src/modules/runs/run.service.ts";

// Never run these writes against the normal development database implicitly.
const enabled =
  process.env.RUN_DISPOSABLE_DB_TESTS === "1" &&
  Boolean(process.env.CONVERSATION_TEST_DATABASE_URL) &&
  process.env.CONVERSATION_TEST_DATABASE_URL === process.env.DATABASE_URL;
const databaseTest = enabled ? test : test.skip;

afterAll(async () => {
  if (enabled) await prisma.$disconnect();
});

async function fixture() {
  const user = await prisma.user.create({
    data: { name: "Test owner", email: `${crypto.randomUUID()}@example.test` },
  });
  const project = await prisma.project.create({
    data: { name: "Test project", source: "EMPTY", userId: user.id },
  });
  const conversation = await prisma.conversation.create({
    data: { title: "Test conversation", projectId: project.id },
  });
  const definition = await prisma.agentDefinition.create({
    data: {
      name: `main-${crypto.randomUUID()}`,
      version: 1,
      systemPrompt: "Test instructions",
      model: "test/model",
      allowedTools: ["bash"],
      canDelegate: true,
    },
  });
  const configuration = {
    ...getRunConfiguration({}),
    mainAgentDefinitionId: definition.id,
  };
  const input = {
    clientMessageId: crypto.randomUUID(),
    text: "Build authentication",
  };
  return { user, project, conversation, definition, configuration, input };
}

async function counts(conversationId: string) {
  return {
    messages: await prisma.chatMessage.count({ where: { conversationId } }),
    runs: await prisma.agentRun.count({ where: { conversationId } }),
    tasks: await prisma.agentTask.count({ where: { conversationId } }),
    executions: await prisma.agentExecution.count({
      where: { conversationId },
    }),
    agents: await prisma.agentInstance.count({ where: { conversationId } }),
    workspaces: await prisma.workspace.count({ where: { conversationId } }),
    events: await prisma.runEvent.count({ where: { conversationId } }),
    dispatches: await prisma.outboxEvent.count({
      where: {
        aggregateId: {
          in: (
            await prisma.agentExecution.findMany({
              where: { conversationId },
              select: { id: true },
            })
          ).map((row) => row.id),
        },
      },
    }),
  };
}

databaseTest(
  "submission persists a linked root execution, user event, and outbox job atomically",
  async () => {
    const f = await fixture();
    const result = await createRunForMessage(
      f.user.id,
      f.conversation.id,
      f.input,
      prisma,
      f.configuration,
    );
    expect(result.replayed).toBe(false);
    expect(result.run).toMatchObject({
      status: "QUEUED",
      maxTokens: "200000",
      maxCost: "10",
    });
    expect(result.message).toMatchObject({
      runId: result.run.id,
      role: "USER",
      status: "COMPLETED",
    });
    expect(() => JSON.stringify(result)).not.toThrow();
    expect(await counts(f.conversation.id)).toEqual({
      messages: 1,
      runs: 1,
      tasks: 1,
      executions: 1,
      agents: 1,
      workspaces: 1,
      events: 1,
      dispatches: 1,
    });

    const execution = await prisma.agentExecution.findUniqueOrThrow({
      where: { id: result.executionId },
    });
    expect(execution).toMatchObject({
      runId: result.run.id,
      conversationId: f.conversation.id,
      status: "QUEUED",
      parentExecutionId: null,
    });
    const event = await prisma.runEvent.findFirstOrThrow({
      where: { runId: result.run.id },
    });
    expect(event).toMatchObject({
      sequence: 1n,
      visibility: "USER",
      type: "run.queued",
      executionId: result.executionId,
    });
    const dispatch = await prisma.outboxEvent.findUniqueOrThrow({
      where: { deduplicationKey: `agent-execution:${result.executionId}` },
    });
    expect(dispatch).toMatchObject({
      status: "PENDING",
      payload: { version: 1, executionId: result.executionId },
    });
    expect(
      await prisma.conversation.findUnique({
        where: { id: f.conversation.id },
      }),
    ).toMatchObject({ activeRunId: result.run.id, nextEventSequence: 2n });
  },
);

databaseTest(
  "concurrent retries return one message/run/execution without duplicate dispatch",
  async () => {
    const f = await fixture();
    const results = await Promise.all([
      createRunForMessage(
        f.user.id,
        f.conversation.id,
        f.input,
        prisma,
        f.configuration,
      ),
      createRunForMessage(
        f.user.id,
        f.conversation.id,
        f.input,
        prisma,
        f.configuration,
      ),
    ]);
    expect(results.map((result) => result.replayed).sort()).toEqual([
      false,
      true,
    ]);
    expect(results[0]?.run.id).toBe(results[1]?.run.id);
    expect(results[0]?.executionId).toBe(results[1]?.executionId);
    expect(await counts(f.conversation.id)).toEqual({
      messages: 1,
      runs: 1,
      tasks: 1,
      executions: 1,
      agents: 1,
      workspaces: 1,
      events: 1,
      dispatches: 1,
    });
  },
  15000,
);

databaseTest(
  "concurrent distinct messages admit one run and reject the other with 409",
  async () => {
    const f = await fixture();
    const results = await Promise.allSettled([
      createRunForMessage(
        f.user.id,
        f.conversation.id,
        f.input,
        prisma,
        f.configuration,
      ),
      createRunForMessage(
        f.user.id,
        f.conversation.id,
        { ...f.input, clientMessageId: crypto.randomUUID() },
        prisma,
        f.configuration,
      ),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(
      rejected?.status === "rejected" ? rejected.reason : null,
    ).toMatchObject({ statusCode: 409 });
    expect((await counts(f.conversation.id)).messages).toBe(1);
  },
  15000,
);

databaseTest(
  "reusing a client message ID for different text returns 409",
  async () => {
    const f = await fixture();
    await createRunForMessage(
      f.user.id,
      f.conversation.id,
      f.input,
      prisma,
      f.configuration,
    );
    await expect(
      createRunForMessage(
        f.user.id,
        f.conversation.id,
        { ...f.input, text: "Different task" },
        prisma,
        f.configuration,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect((await counts(f.conversation.id)).messages).toBe(1);
  },
);

databaseTest(
  "unauthorized users cannot read conversations, messages, runs, or submit work",
  async () => {
    const f = await fixture();
    const result = await createRunForMessage(
      f.user.id,
      f.conversation.id,
      f.input,
      prisma,
      f.configuration,
    );
    await expect(
      getConversationById("other-user", f.conversation.id),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      listConversationMessages("other-user", f.conversation.id, { limit: 20 }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(getRun("other-user", result.run.id)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      createRunForMessage(
        "other-user",
        f.conversation.id,
        f.input,
        prisma,
        f.configuration,
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
  },
);

databaseTest(
  "message history paginates without crossing conversation boundaries",
  async () => {
    const f = await fixture();
    const result = await createRunForMessage(
      f.user.id,
      f.conversation.id,
      f.input,
      prisma,
      f.configuration,
    );
    const assistant = await prisma.chatMessage.create({
      data: {
        conversationId: f.conversation.id,
        runId: result.run.id,
        role: "ASSISTANT",
        status: "COMPLETED",
        content: { type: "text", text: "Completed" },
        createdAt: new Date(Date.now() + 1000),
      },
    });
    const first = await listConversationMessages(f.user.id, f.conversation.id, {
      limit: 1,
    });
    expect(first.messages[0]?.id).toBe(assistant.id);
    expect(first.pagination.nextCursor).toBe(assistant.id);
    const next = await listConversationMessages(f.user.id, f.conversation.id, {
      limit: 1,
      cursor: assistant.id,
    });
    expect(next.messages[0]?.id).toBe(result.message.id);
    expect(next.pagination.nextCursor).toBeNull();
    const other = await fixture();
    await expect(
      listConversationMessages(other.user.id, other.conversation.id, {
        limit: 1,
        cursor: assistant.id,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(
      (await getConversationById(f.user.id, f.conversation.id)).counts,
    ).toEqual({ chatMessages: 2, agentRuns: 1 });
    expect(await getRun(f.user.id, result.run.id)).toMatchObject({
      execution: { id: result.executionId },
      counts: { tasks: 1, executions: 1, artifacts: 0 },
    });
  },
);

databaseTest(
  "later turns reuse the conversation agent and workspace and advance event sequences",
  async () => {
    const f = await fixture();
    const first = await createRunForMessage(
      f.user.id,
      f.conversation.id,
      f.input,
      prisma,
      f.configuration,
    );
    await prisma.agentRun.update({
      where: { id: first.run.id },
      data: { status: "COMPLETED" },
    });
    const second = await createRunForMessage(
      f.user.id,
      f.conversation.id,
      { text: "Add tests", clientMessageId: crypto.randomUUID() },
      prisma,
      f.configuration,
    );
    expect(second.run.id).not.toBe(first.run.id);
    expect(await counts(f.conversation.id)).toMatchObject({
      agents: 1,
      workspaces: 1,
      runs: 2,
      events: 2,
    });
    expect(
      (
        await prisma.runEvent.findMany({
          where: { conversationId: f.conversation.id },
          orderBy: { sequence: "asc" },
        })
      ).map((event) => event.sequence),
    ).toEqual([1n, 2n]);
  },
);

databaseTest(
  "archived conversations reject new work but allow replay of an accepted submission",
  async () => {
    const f = await fixture();
    await createRunForMessage(
      f.user.id,
      f.conversation.id,
      f.input,
      prisma,
      f.configuration,
    );
    await prisma.conversation.update({
      where: { id: f.conversation.id },
      data: { status: "ARCHIVED" },
    });
    expect(
      (
        await createRunForMessage(
          f.user.id,
          f.conversation.id,
          f.input,
          prisma,
          f.configuration,
        )
      ).replayed,
    ).toBe(true);
    await expect(
      createRunForMessage(
        f.user.id,
        f.conversation.id,
        { ...f.input, clientMessageId: crypto.randomUUID() },
        prisma,
        f.configuration,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  },
);

databaseTest(
  "missing main definition fails with 503 before persisting submission resources",
  async () => {
    const f = await fixture();
    await prisma.agentDefinition.delete({ where: { id: f.definition.id } });
    await expect(
      createRunForMessage(
        f.user.id,
        f.conversation.id,
        f.input,
        prisma,
        f.configuration,
      ),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(await counts(f.conversation.id)).toEqual({
      messages: 0,
      runs: 0,
      tasks: 0,
      executions: 0,
      agents: 0,
      workspaces: 0,
      events: 0,
      dispatches: 0,
    });
  },
);

databaseTest(
  "outbox failure rolls back the message, run, agent/workspace bootstrap, and event cursor",
  async () => {
    const f = await fixture();
    const failure = new Error("Injected outbox failure");
    type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
    const failingDatabase = {
      agentRun: prisma.agentRun,
      $transaction: ((
        callback: (tx: Transaction) => Promise<unknown>,
        options?: Parameters<typeof prisma.$transaction>[1],
      ) =>
        prisma.$transaction(
          (tx) =>
            callback(
              new Proxy(tx, {
                get(target, property) {
                  if (property === "outboxEvent")
                    return {
                      create: async () => {
                        throw failure;
                      },
                    };
                  return Reflect.get(target, property);
                },
              }),
            ),
          options,
        )) as typeof prisma.$transaction,
    };
    await expect(
      createRunForMessage(
        f.user.id,
        f.conversation.id,
        f.input,
        failingDatabase,
        f.configuration,
      ),
    ).rejects.toBe(failure);
    expect(await counts(f.conversation.id)).toEqual({
      messages: 0,
      runs: 0,
      tasks: 0,
      executions: 0,
      agents: 0,
      workspaces: 0,
      events: 0,
      dispatches: 0,
    });
    expect(
      await prisma.conversation.findUnique({
        where: { id: f.conversation.id },
      }),
    ).toMatchObject({ activeRunId: null, nextEventSequence: 1n });
  },
);

databaseTest(
  "authenticated HTTP routes create, retrieve, paginate, and replay a submission",
  async () => {
    const { app } = await import("../../src/app.ts");
    const { env } = await import("../../src/config/env.ts");
    const server = app.listen(0, "127.0.0.1");
    const previousDefinition = process.env.MAIN_AGENT_DEFINITION_ID;
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
      });
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Missing test server address");
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const signup = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: env.clientUrl },
        body: JSON.stringify({
          name: "HTTP test user",
          email: `${crypto.randomUUID()}@example.test`,
          password: "Test-password-123!",
        }),
      });
      expect(signup.ok).toBe(true);
      const user = ((await signup.json()) as { user: { id: string } }).user;
      const cookie = signup.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ");
      expect(cookie).toContain("session_token=");
      const project = await prisma.project.create({
        data: { name: "HTTP project", source: "EMPTY", userId: user.id },
      });
      const definition = await prisma.agentDefinition.create({
        data: {
          name: `http-main-${crypto.randomUUID()}`,
          systemPrompt: "Test instructions",
          model: "test/model",
        },
      });
      process.env.MAIN_AGENT_DEFINITION_ID = definition.id;
      const headers = { cookie, "content-type": "application/json" };
      const created = await fetch(
        `${baseUrl}/api/v1/projects/${project.id}/conversations`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ title: "HTTP conversation" }),
        },
      );
      expect(created.status).toBe(201);
      const conversationId = (
        (await created.json()) as { data: { id: string } }
      ).data.id;
      const details = await fetch(
        `${baseUrl}/api/v1/conversations/${conversationId}`,
        { headers },
      );
      expect(details.status).toBe(200);
      expect(
        (
          (await details.json()) as {
            data: { counts: { chatMessages: number } };
          }
        ).data.counts.chatMessages,
      ).toBe(0);
      const input = {
        clientMessageId: crypto.randomUUID(),
        text: "  Build a feature  ",
      };
      const submitted = await fetch(
        `${baseUrl}/api/v1/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers,
          body: JSON.stringify(input),
        },
      );
      expect(submitted.status).toBe(202);
      const result = (
        (await submitted.json()) as {
          data: {
            executionId: string;
            run: { id: string; maxTokens: string };
            message: { content: { text: string } };
          };
        }
      ).data;
      expect(result.message.content.text).toBe("Build a feature");
      expect(typeof result.run.maxTokens).toBe("string");
      const replay = await fetch(
        `${baseUrl}/api/v1/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers,
          body: JSON.stringify(input),
        },
      );
      expect(replay.status).toBe(200);
      expect(
        (
          (await replay.json()) as {
            data: { replayed: boolean; executionId: string };
          }
        ).data,
      ).toMatchObject({ replayed: true, executionId: result.executionId });
      const messages = await fetch(
        `${baseUrl}/api/v1/conversations/${conversationId}/messages?limit=1`,
        { headers },
      );
      expect(messages.status).toBe(200);
      expect(
        ((await messages.json()) as { data: unknown[] }).data,
      ).toHaveLength(1);
      const run = await fetch(`${baseUrl}/api/v1/runs/${result.run.id}`, {
        headers,
      });
      expect(run.status).toBe(200);
      expect(
        ((await run.json()) as { data: { status: string } }).data.status,
      ).toBe("QUEUED");
      expect(
        (await fetch(`${baseUrl}/api/v1/runs/${result.run.id}`)).status,
      ).toBe(401);
    } finally {
      if (previousDefinition === undefined)
        delete process.env.MAIN_AGENT_DEFINITION_ID;
      else process.env.MAIN_AGENT_DEFINITION_ID = previousDefinition;
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
  15000,
);
