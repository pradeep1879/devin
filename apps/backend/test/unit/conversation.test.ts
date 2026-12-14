import { expect, mock, test } from "bun:test";
import type { NextFunction, Request, Response } from "express";
import { errorMiddleware } from "../../src/http/middleware/error-handler.ts";
import {
  createConversationController,
  listConversationsController,
} from "../../src/modules/conversations/conversation.controller.ts";
import {
  createConversation,
  listConversations,
} from "../../src/modules/conversations/conversation.service.ts";

const projectId = "00000000-0000-4000-8000-000000000001";
const conversationId = "00000000-0000-4000-8000-000000000002";
const userId = "user-1";

function conversation(id = conversationId) {
  return {
    id,
    projectId,
    title: "Build authentication",
    status: "ACTIVE",
    activeRunId: null,
    createdAt: new Date("2026-11-30T00:00:00Z"),
    updatedAt: new Date("2026-11-30T00:00:00Z"),
  };
}

function database(options: {
  owned?: boolean;
  cursorFound?: boolean;
  rows?: ReturnType<typeof conversation>[];
} = {}) {
  const calls = {
    project: {
      findFirst: mock(async () => options.owned === false ? null : { id: projectId }),
    },
    conversation: {
      create: mock(async () => conversation()),
      findFirst: mock(async () => options.cursorFound === false ? null : { id: conversationId }),
      findMany: mock(async () => options.rows ?? []),
    },
  };

  return {
    calls,
    client: calls as unknown as NonNullable<Parameters<typeof createConversation>[3]>,
  };
}

test("creation checks project ownership and selects JSON-safe public metadata", async () => {
  const db = database();
  const result = await createConversation(userId, projectId, { title: "Build authentication" }, db.client);

  expect(db.calls.project.findFirst).toHaveBeenCalledWith({
    where: { id: projectId, userId },
    select: { id: true, source: true, currentCommit: true },
  });
  expect(db.calls.conversation.create).toHaveBeenCalledWith({
    data: { projectId, title: "Build authentication" },
    select: {
      id: true,
      projectId: true,
      title: true,
      status: true,
      activeRunId: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  expect(JSON.parse(JSON.stringify(result)).id).toBe(conversationId);
});

test("creation rejects inaccessible projects before inserting a conversation", async () => {
  const db = database({ owned: false });

  await expect(createConversation(userId, projectId, { title: "Test" }, db.client))
    .rejects.toMatchObject({ statusCode: 404, message: "Project not found" });
  expect(db.calls.conversation.create).not.toHaveBeenCalled();
});

test("listing rejects inaccessible projects instead of returning their conversations", async () => {
  const db = database({ owned: false });

  await expect(listConversations(userId, projectId, { limit: 20 }, db.client))
    .rejects.toMatchObject({ statusCode: 404 });
  expect(db.calls.conversation.findMany).not.toHaveBeenCalled();
});

test("listing returns a bounded page and a cursor only when another page exists", async () => {
  const rows = [conversation("first"), conversation("second"), conversation("third")];
  const db = database({ rows });

  const result = await listConversations(userId, projectId, { limit: 2 }, db.client);
  expect(result.conversations.map(row => row.id)).toEqual(["first", "second"]);
  expect(result.pagination).toEqual({ limit: 2, nextCursor: "second" });
  expect(db.calls.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { projectId, project: { userId } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 3,
  }));

  const lastPage = database({ rows: rows.slice(0, 2) });
  expect((await listConversations(userId, projectId, { limit: 2 }, lastPage.client)).pagination.nextCursor).toBeNull();
});

test("listing rejects a cursor that is missing or belongs to another project", async () => {
  const db = database({ cursorFound: false });

  await expect(listConversations(userId, projectId, { limit: 20, cursor: conversationId }, db.client))
    .rejects.toMatchObject({ statusCode: 400, message: "Invalid conversation cursor" });
  expect(db.calls.conversation.findFirst).toHaveBeenCalledWith({
    where: { id: conversationId, projectId },
    select: { id: true },
  });
  expect(db.calls.conversation.findMany).not.toHaveBeenCalled();
});

test("listing skips a valid cursor and returns an empty page without a next cursor", async () => {
  const db = database();
  const result = await listConversations(userId, projectId, { limit: 20, cursor: conversationId }, db.client);

  expect(db.calls.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
    cursor: { id: conversationId },
    skip: 1,
    take: 21,
  }));
  expect(result).toEqual({ conversations: [], pagination: { limit: 20, nextCursor: null } });
});

function response(authenticated = true) {
  const result = {
    locals: authenticated ? { authSession: { user: { id: userId } } } : {},
    status: mock((_status: number) => result),
    json: mock((_body: unknown) => result),
  };
  return { calls: result, value: result as unknown as Response };
}

for (const [name, controller] of [
  ["POST", createConversationController],
  ["GET", listConversationsController],
] as const) {
  test(`${name} controller forwards missing authentication to the centralized error handler`, async () => {
    const res = response(false);
    const next = mock((_error?: unknown) => {});
    await controller({} as Request, res.value, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
    expect(res.calls.json).not.toHaveBeenCalled();
  });

  test(`${name} controller forwards invalid project IDs as a 400 error`, async () => {
    const res = response();
    const next = mock((_error?: unknown) => {});
    await controller({ params: { projectId: "invalid" } } as unknown as Request, res.value, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
}

test("POST rejects a whitespace-only title through the centralized error handler", async () => {
  const res = response();
  const request = { params: { projectId }, body: { title: "   " } } as unknown as Request;
  const next: NextFunction = error => errorMiddleware(error, request, res.value, () => {});

  await createConversationController(request, res.value, next);

  expect(res.calls.status).toHaveBeenCalledWith(400);
  expect(res.calls.json).toHaveBeenCalledWith({ success: false, message: "Title is required" });
});

for (const query of [{ limit: "101" }, { limit: "0" }, { limit: "1.5" }, { limit: ["1", "2"] }, { cursor: "invalid" }]) {
  test(`GET rejects invalid pagination ${JSON.stringify(query)}`, async () => {
    const res = response();
    const next = mock((_error?: unknown) => {});

    await listConversationsController({ params: { projectId }, query } as unknown as Request, res.value, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(res.calls.json).not.toHaveBeenCalled();
  });
}
