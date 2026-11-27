import { describe, expect, test } from "bun:test";
import { createSetupState, verifySetupState } from "./setup-state.ts";

describe("GitHub setup state", () => {
  test("binds installation callback state to the authenticated user", () => {
    const state = createSetupState("user-123");
    expect(verifySetupState(state, "user-123")).toBe(true);
    expect(verifySetupState(state, "other-user")).toBe(false);
    expect(verifySetupState(`${state}tampered`, "user-123")).toBe(false);
  });
});
