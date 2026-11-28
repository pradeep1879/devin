import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Server } from "node:http";
import { app } from "../src/app.ts";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected an HTTP server address");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("exposes auth health and an anonymous session", async () => {
  const ready = await fetch(`${baseUrl}/api/auth/ok`);
  expect(ready.status).toBe(200);

  const session = await fetch(`${baseUrl}/api/v1/auth/session`);
  expect(session.status).toBe(200);
  expect(await session.json()).toBeNull();
});

test("rejects requests to protected auth endpoints without a session", async () => {
  const response = await fetch(`${baseUrl}/api/v1/auth/me`);
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ success: false, message: "Authentication required" });
});

for (const provider of ["google", "github"] as const) {
  test(`starts ${provider} sign-in with an HttpOnly state cookie`, async () => {
    const response = await fetch(`${baseUrl}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ provider, callbackURL: "http://localhost:3000/" }),
    });
    const body = await response.json() as { url?: string; redirect?: boolean };
    const expectedHost = provider === "google" ? "accounts.google.com" : "github.com";

    expect(response.ok).toBe(true);
    expect(body.redirect).toBe(true);
    expect(new URL(body.url ?? "http://invalid").hostname).toBe(expectedHost);
    expect(response.headers.get("set-cookie")?.toLowerCase()).toContain("httponly");
  });
}
