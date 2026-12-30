import { test, expect } from "bun:test";
import { splitPatch, patchRows } from "./patch";
test("matches paths with spaces even when one file has no patch", () => {
  const d = splitPatch(
    "diff --git a/file one b/file one\n@@ -1 +1 @@\n-a\n+b",
    ["image.png", "file one"],
  );
  expect(d.has("image.png")).toBe(false);
  expect(d.get("file one")).toStartWith("@@");
});
test("hunks restart counters and additions do not advance the old number", () => {
  const result = patchRows(
    "--- a/x\n+++ b/x\n@@ -3,1 +4,2 @@\n+hi\n line\n@@ -30 +31 @@\n-hello\n+world",
    7,
  );
  expect(result.rows.map((r) => [r.old, r.current])).toEqual([
    [null, null],
    [null, null],
    [null, null],
    [null, 4],
    [3, 5],
    [null, null],
    [30, null],
  ]);
  expect(result.hasMore).toBe(true);
});
