import { expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { snapshot, watch, type Progress } from "./service";
import { singleFlight, reconcile } from "./useRun";
import type { Conversation } from "../conversations/api";
import { feedback } from "../changes/service";

test("writing and saving replace snapshots, tools retain text", () => {
  let p: Progress = { status: "RUNNING" };
  for (const text of ["Hel", "Hello"])
    p = snapshot(p, { stage: "writing", text });
  expect(p.text).toBe("Hello");
  expect(snapshot(p, { stage: "tool", tool: "bash" }).text).toBe("Hello");
  expect(snapshot(p, { stage: "saving", text: "Hello!" })).toEqual({
    status: "RUNNING",
    text: "Hello!",
    activity: "Saving changes",
  });
});
test("double submit is ignored until settled, then follow-up is allowed", async () => {
  const submit = singleFlight();
  let count = 0;
  const write = async () => {
    count++;
  };
  await Promise.all([submit(write), submit(write)]);
  expect(count).toBe(1);
  await submit(write);
  expect(count).toBe(2);
});
for (const status of [
  "COMPLETED",
  "CANCELLED",
  "FAILED",
  "navigation",
] as const) {
  test(status + " closes stream and ignores late previews", () => {
    const stream = Object.assign(new EventTarget(), {
      closed: false,
      close() {
        this.closed = true;
      },
    });
    const events: Progress[] = [];
    const stop = watch(
      "c",
      "r",
      false,
      (event) => events.push(event),
      (url) => {
        expect(url.endsWith("/api/v1/conversations/c/runs/r/stream")).toBe(
          true,
        );
        return stream as unknown as EventSource;
      },
    );
    if (status === "navigation") stop();
    else
      stream.dispatchEvent(
        new MessageEvent("status", {
          data: JSON.stringify({ status, runId: "r" }),
        }),
      );
    stream.dispatchEvent(
      new MessageEvent("preview", {
        data: '{"stage":"writing","text":"late"}',
      }),
    );
    expect(stream.closed).toBe(true);
    expect(events).toEqual(status === "navigation" ? [] : [{ status }]);
  });
}
test("terminal reconciliation invalidates messages, diff, metadata and list only for this conversation", () => {
  const client = new QueryClient();
  const c = { id: "c", projectId: "p", activeRunId: "r" } as Conversation;
  const keys = [
    ["thread", "c"],
    ["thread", "c", "messages"],
    ["thread", "c", "diff", "commit"],
    ["conversations", "p"],
  ];
  for (const key of [...keys, ["thread", "other"]]) client.setQueryData(key, c);
  reconcile(client, c, "r");
  for (const key of keys)
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(client.getQueryState(["thread", "other"])?.isInvalidated).toBe(false);
  expect(
    client.getQueryData<Conversation>(["thread", "c"])?.activeRunId,
  ).toBeNull();
  client.clear();
});
test("PR outcomes distinguish no-op, created, updated and closed states", () => {
  for (const action of ["NONE", "CREATED", "UPDATED"] as const)
    for (const status of ["OPEN", "CLOSED", "MERGED"] as const)
      expect(feedback({ action, status, prNumber: 1, prUrl: "" })).toContain(
        status === "OPEN"
          ? action === "NONE"
            ? "up to date"
            : action.toLowerCase()
          : status.toLowerCase(),
      );
});

import { apiClient } from "@/lib/api-client";
for (const unconfirmed of [true, false]) {
  test(
    unconfirmed
      ? "unconfirmed checks status without resending"
      : "disconnect falls back to status and closes on completion",
    async () => {
      const original = apiClient.defaults.adapter;
      const calls: string[] = [];
      const stream = Object.assign(new EventTarget(), {
        close() {},
        onerror: undefined as undefined | (() => void),
      });
      apiClient.defaults.adapter = async (config) => {
        calls.push(config.method + " " + config.url);
        return {
          config,
          status: 200,
          statusText: "OK",
          headers: {},
          data: { runId: "r", status: "COMPLETED" },
        };
      };
      try {
        const done = Promise.withResolvers<void>();
        const stop = watch(
          "c",
          "r",
          unconfirmed,
          (p) => {
            if (p.status === "COMPLETED") done.resolve();
          },
          () => stream as unknown as EventSource,
        );
        if (!unconfirmed) stream.onerror?.();
        await done.promise;
        stop();
        expect(calls).toEqual(["get /v1/conversations/c/runs/r"]);
      } finally {
        apiClient.defaults.adapter = original;
      }
    },
  );
}
