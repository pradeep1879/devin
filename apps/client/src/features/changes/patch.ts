// match by path so a missing binary section can't shift the next file
export function splitPatch(diff: string, paths: string[]) {
  const chunks = diff.split(/^diff --git /m);
  const found = new Map<string, string>();
  if (chunks.length === 1 && paths.length === 1) {
    found.set(paths[0]!, diff);
    return found;
  }
  const known = new Set(paths);
  for (const chunk of chunks.slice(1)) {
    const end = chunk.indexOf("\n");
    if (end < 0) continue;
    const header = chunk.slice(0, end);
    const middle = (header.length - 1) / 2;
    const path = header.slice(2, middle);
    if (known.has(path) && header === "a/" + path + " b/" + path)
      found.set(path, chunk.slice(end + 1));
  }
  return found;
}
export function patchRows(text: string, limit: number) {
  let before = 0,
    after = 0,
    inHunk = false;
  const lines = text.replace(/\n$/, "").split("\n", limit + 1);
  const rows = lines.slice(0, limit).map((line) => {
    const header = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (header) {
      inHunk = true;
      before = Number(header[1]);
      after = Number(header[2]);
    }
    const added = inHunk && line.startsWith("+"),
      removed = inHunk && line.startsWith("-");
    const context = inHunk && line.startsWith(" ");
    return {
      line,
      kind: header ? "hunk" : added ? "added" : removed ? "removed" : "",
      old: removed || context ? before++ : null,
      current: added || context ? after++ : null,
    };
  });
  return { rows, hasMore: lines.length > limit };
}
