import { describe, expect, mock, test } from "bun:test";

process.env.BETTER_AUTH_SECRET ??= "test-secret-that-is-long-enough-for-better-auth";
process.env.GITHUB_APP_ID ??= "12345";
process.env.GITHUB_CLIENT_ID ??= "Iv1.test-client";
process.env.GITHUB_CLIENT_SECRET ??= "test-client-secret";
process.env.GITHUB_PRIVATE_KEY ??= "-----BEGIN PRIVATE KEY-----\ninvalid-test-key\n-----END PRIVATE KEY-----";
process.env.GITHUB_APP_SLUG ??= "test-app";

const { createRequireAuth } = await import("../../middleware/auth.middleware.ts");

function responseStub() {
  const response = {
    locals: {} as Record<string, unknown>,
    statusCode: 200,
    payload: undefined as unknown,
    status(code: number) { this.statusCode = code; return this; },
    json(payload: unknown) { this.payload = payload; return this; },
  };
  return response;
}

describe("authenticated API middleware", () => {
  test("rejects requests without a valid Better Auth session", async () => {
    const response = responseStub();
    const next = mock((error?: unknown) => error);
    const middleware = createRequireAuth(async () => null);
    await middleware({ headers: {} } as never, response as never, next as never);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 401, message: "Authentication required" });
  });

  test("derives ownership from the validated session user", async () => {
    const response = responseStub();
    const next = mock(() => undefined);
    const user = { id: "user-1", email: "user@example.com", name: "User" };
    const request = { headers: { cookie: "session=opaque-token" } } as import("express").Request;
    const middleware = createRequireAuth(async () => ({ user }));
    await middleware(request, response as never, next as never);
    expect(request.user).toEqual(user);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
