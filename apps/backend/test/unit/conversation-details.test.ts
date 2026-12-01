import { expect, mock, test } from "bun:test";
import type { Request, Response } from "express";
import {
  getConversationController,
  listMessagesController,
  submitMessageController,
} from "../../src/modules/conversations/conversation.controller.ts";
import {
  getConversationById,
  listConversationMessages,
} from "../../src/modules/conversations/conversation.service.ts";
import { getRunController } from "../../src/modules/runs/run.controller.ts";
import {
  getRunConfiguration,
  resolveRunBudgets,
} from "../../src/modules/runs/run.policy.ts";
import { getRun } from "../../src/modules/runs/run.service.ts";
import { submitMessageSchema } from "../../src/modules/conversations/conversation.validation.ts";

const conversationId = "00000000-0000-4000-8000-000000000001";
const userId = "owner";

test("conversation detail lookup scopes ownership and omits internal sequences", async () => {
  const findFirst = mock(async (_query?: unknown) => ({
    id: conversationId,
    title: "Test",
    _count: { chatMessages: 2, agentRuns: 1 },
  }));
  const db = { conversation: { findFirst } } as unknown as NonNullable<
    Parameters<typeof getConversationById>[2]
  >;
  expect(await getConversationById(userId, conversationId, db)).toMatchObject({
    counts: { chatMessages: 2 },
  });
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: conversationId, project: { userId } },
    }),
  );
  expect(findFirst.mock.calls[0]?.[0]).not.toHaveProperty(
    "select.nextEventSequence",
  );
});

test("detail and run lookups return 404 for inaccessible resources", async () => {
  const db = {
    conversation: { findFirst: async () => null },
    agentRun: { findFirst: async () => null },
  };
  await expect(
    getConversationById(
      userId,
      conversationId,
      db as unknown as NonNullable<Parameters<typeof getConversationById>[2]>,
    ),
  ).rejects.toMatchObject({ statusCode: 404 });
  await expect(
    getRun(
      userId,
      conversationId,
      db as unknown as NonNullable<Parameters<typeof getRun>[2]>,
    ),
  ).rejects.toMatchObject({ statusCode: 404 });
});

test("message pagination rejects another conversation's cursor before querying messages", async () => {
  const findMany = mock(async () => []);
  const db = {
    conversation: { findFirst: async () => ({ id: conversationId }) },
    chatMessage: { findFirst: mock(async () => null), findMany },
  };
  await expect(
    listConversationMessages(
      userId,
      conversationId,
      { limit: 20, cursor: "other" },
      db as unknown as NonNullable<
        Parameters<typeof listConversationMessages>[3]
      >,
    ),
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(db.chatMessage.findFirst).toHaveBeenCalledWith({
    where: { id: "other", conversationId },
    select: { id: true },
  });
  expect(findMany).not.toHaveBeenCalled();
});

test("message pagination enforces ownership, returns newest-first, and bounds the page", async () => {
  const findMany = mock(async () => [
    { id: "newest" },
    { id: "next" },
    { id: "older" },
  ]);
  const db = {
    conversation: { findFirst: async () => ({ id: conversationId }) },
    chatMessage: { findMany },
  };
  const result = await listConversationMessages(
    userId,
    conversationId,
    { limit: 2 },
    db as unknown as NonNullable<
      Parameters<typeof listConversationMessages>[3]
    >,
  );
  expect(result.messages.map((message) => message.id)).toEqual([
    "newest",
    "next",
  ]);
  expect(result.pagination).toEqual({ limit: 2, nextCursor: "next" });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { conversationId, conversation: { project: { userId } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 3,
    }),
  );
});

test("run status serializes BigInt and Decimal budgets and includes the latest root attempt", async () => {
  const findFirst = mock(async () => ({
    id: "run",
    maxTokens: 200000n,
    maxCost: { toString: () => "1.25" },
    executions: [{ id: "attempt-2" }],
    _count: { tasks: 1 },
  }));
  const result = await getRun(userId, "run", {
    agentRun: { findFirst },
  } as unknown as NonNullable<Parameters<typeof getRun>[2]>);
  expect(result).toMatchObject({
    maxTokens: "200000",
    maxCost: "1.25",
    execution: { id: "attempt-2" },
  });
  expect(() => JSON.stringify(result)).not.toThrow();
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: "run", project: { userId } } }),
  );
});

test("message validation requires a retry key, trims text, and ignores client budget or identity fields", () => {
  expect(
    submitMessageSchema.parse({
      clientMessageId: conversationId,
      text: "  hello  ",
      userId: "attacker",
      maxCost: 1000,
    }),
  ).toEqual({ clientMessageId: conversationId, text: "hello" });
  expect(submitMessageSchema.safeParse({ text: "hello" }).success).toBe(false);
  expect(
    submitMessageSchema.safeParse({
      clientMessageId: conversationId,
      text: " ",
    }).success,
  ).toBe(false);
});

test("definition budgets cannot exceed server ceilings and decimal comparison is exact", () => {
  const ceilings = getRunConfiguration({}).budgets;
  const budgets = resolveRunBudgets(
    { maxTokens: "999999999999", maxCost: "0.00000001", maxDepth: 2 },
    ceilings,
  );
  expect(budgets.maxTokens).toBe(ceilings.maxTokens);
  expect(budgets.maxCost).toBe("0.00000001");
  expect(budgets.maxDepth).toBe(2);
  expect(() => resolveRunBudgets({ maxDepth: 5 }, ceilings)).toThrow();
  expect(() => resolveRunBudgets({ maxCost: "invalid" }, ceilings)).toThrow(
    "budgets are invalid",
  );
  expect(() => getRunConfiguration({ RUN_MAX_DEPTH: "5" })).toThrow(
    "configuration is invalid",
  );
});

for (const [name, controller, key] of [
  ["conversation details", getConversationController, "conversationId"],
  ["messages", listMessagesController, "conversationId"],
  ["submission", submitMessageController, "conversationId"],
  ["run status", getRunController, "runId"],
] as const) {
  test(`${name} forwards authentication and ID errors to centralized handling`, async () => {
    const next = mock((_error?: unknown) => {});
    await controller({} as Request, { locals: {} } as Response, next);
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ statusCode: 401 }),
    );
    await controller(
      { params: { [key]: "invalid" } } as unknown as Request,
      {
        locals: { authSession: { user: { id: userId } } },
      } as unknown as Response,
      next,
    );
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
}
