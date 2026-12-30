import { test, expect } from "bun:test";
import { validatePreview } from "./service";
test("preview requires a separate HTTPS origin without embedded credentials", () => {
  const origin = "https://client.example.test";
  const check = (s: string) => validatePreview(s, origin);
  for (const url of [
    origin + "/app",
    "http://dev.test/",
    "https://account:pass@dev.test/",
    "/local",
    "data:text/html,preview",
  ])
    expect(() => check(url)).toThrow();
  expect(check("https://3000-preview.example.test/app")).toBe(
    "https://3000-preview.example.test/app",
  );
});
