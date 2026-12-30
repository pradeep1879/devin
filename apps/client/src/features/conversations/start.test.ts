import { expect, test } from "bun:test";
import { titleFromPrompt } from "./useStart";
test("uses a short readable title from the first line", () => {
  expect(titleFromPrompt("   Add   a button   \n\nDetails and logs")).toBe(
    "Add a button",
  );
  expect(
    titleFromPrompt("Investigate " + "streaming ".repeat(50)).length,
  ).toBeLessThanOrEqual(72);
  expect(titleFromPrompt("")).toBe("New conversation");
});
test("a long title never splits an emoji surrogate pair", () => {
  const value = titleFromPrompt("a".repeat(68) + "🚀".repeat(8));
  expect(value).toBe("a".repeat(68) + "…");
});
