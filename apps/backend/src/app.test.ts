import { afterEach, expect, test } from "bun:test";
import type { Server } from "node:http";
import { app } from "./app.ts";

let server: Server | undefined;
afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
});

test("Express API exposes a health endpoint and JSON 404 responses", async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server!.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP server address");
  const port = address.port;
  const health = await fetch(`http://127.0.0.1:${port}/health`);
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ status: "ok" });
  const missing = await fetch(`http://127.0.0.1:${port}/not-found`);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "Not found" });
});
