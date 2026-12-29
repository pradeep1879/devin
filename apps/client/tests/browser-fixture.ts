// Run after bun run build. Isolated loopback-only visual tests, no real upstream.
const project = {
  id: "p",
  name: "cloud-agent",
  source: "GITHUB",
  githubBranch: "main",
  githubRepositoryId: "repo",
  currentCommit: "f63c0e22",
  updatedAt: new Date().toISOString(),
};
const conversation = {
  id: "c",
  title: "Handle session expiry during reconnect",
  projectId: "p",
  baseCommit: project.currentCommit,
  currentCommit: "da2e4fc9",
  activeRunId: null,
  updatedAt: project.updatedAt,
};
const messages = [
  {
    id: "1",
    role: "USER",
    content:
      "Handle expired sessions when the stream reconnects. Add a regression test.",
    createdAt: project.updatedAt,
  },
  {
    id: "2",
    role: "ASSISTANT",
    content:
      "Updated **session recovery** in `src/stream.ts`. Reconnect now checks the session before opening another stream.\n\n```ts\nconst session = await getSession({ signal })\nif (!session) return redirectToLogin({ returnTo: location.pathname, reason: 'expired' })\n```\n\nThe new test covers expired cookies and verifies that the previous stream closes.",
    createdAt: project.updatedAt,
  },
];
const data: Record<string, unknown> = {
  "/api/auth/get-session": {
    session: { id: "test", expiresAt: "2040-01-01" },
    user: { name: "Alex", email: "test@example.com", id: "test" },
  },
  "/api/v1/projects": [
    project,
    {
      ...project,
      id: "b",
      name: "personal-site",
      source: "EMPTY",
      githubBranch: null,
    },
    { ...project, id: "d", name: "web-platform-" + "long-".repeat(14) },
  ],
  "/api/v1/projects/p": project,
  "/api/v1/projects/p/conversations": [
    conversation,
    ...[
      "Add keyboard shortcuts to the composer",
      "Document the live preview API",
      "Fix the project import dialog",
      "long".repeat(35),
    ].map((title, i) => ({ ...conversation, id: String(i), title })),
  ],
  "/api/v1/projects/b/conversations": [],
  "/api/v1/conversations/c": conversation,
  "/api/v1/conversations/c/messages": messages,
  "/api/github/repositories": {
    repositories: [
      {
        id: "repo",
        fullName: "alex/cloud-agent",
        visibility: "public",
        defaultBranch: "main",
      },
    ],
  },
  "/api/github/installations": {
    installations: [
      {
        id: "one",
        installationId: "1",
        accountType: "User",
        accountLogin: "alex",
        status: "ACTIVE",
        repositoryCount: 1,
      },
    ],
  },
  "/api/v1/conversations/c/diff": {
    ...conversation,
    filesChanged: 2,
    additions: 1,
    deletions: 1,
    files: [
      { path: "src/stream.ts", status: "MODIFIED", additions: 1, deletions: 1 },
      { path: "icon.png", status: "ADDED", additions: null, deletions: null },
    ],
    diff: "diff --git a/src/stream.ts b/src/stream.ts\n@@ -1 +1 @@\n- reconnect()\n+ await validateSessionBeforeReconnecting()",
  },
};
for (const port of [4011, 4012])
  Bun.serve({
    hostname: "127.0.0.1",
    port,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path.startsWith("/api/")) {
        console.log(req.method, path);
        if (req.method !== "GET" || !(path in data))
          return Response.json(
            { message: "Unhandled fixture" },
            { status: 404 },
          );
        return Response.json(
          port === 4012 && path === "/api/v1/projects" ? [] : data[path],
        );
      }
      return new Response(
        Bun.file(
          "dist/" +
            (/^\/[\w-]+\.(js|css|svg)$/.test(path)
              ? path.slice(1)
              : "index.html"),
        ),
      );
    },
  });
