# Cloud Agent client

This folder replaces `apps/client` in the existing Bun monorepo. Keep your local `.env` and any uncommitted edits in a backup before replacing the old folder. Run `bun install` from the repository root to update the shared lockfile. Then run `cd apps/client` and `bun run dev`. Keep the existing backend, agent and infrastructure running.

Open [localhost:3001](http://localhost:3001). Copy `.env.example` to `.env` only if you need a new local configuration.

| Variable | Purpose |
| --- | --- |
| `CLIENT_PORT` | Bun client port, default 3001 |
| `BACKEND_URL` | REST and authentication proxy target, default http://127.0.0.1:3005 |
| `BUN_PUBLIC_AGENT_ORIGIN` | Browser-facing agent origin for live SSE, default http://localhost:3006 |

The agent origin is compiled into the bundle. Restart or rebuild after changing it. Keep private credentials out of public variables. Use matching client origins on the backend and agent, a shared Better Auth configuration, and a hostname that receives the session cookie. Avoid switching between localhost and 127.0.0.1 in browser URLs.

## Workflow

- Create a blank project or import a GitHub repository. Use GitHub repositories in the sidebar to manage and sync access.
- Select a project and send the first task. This creates a conversation titled from the first line. The pencil renames it. If the first send fails after creation, check the conversation history before retrying the preserved draft.
- During a run, follow the activity under the agent response. Send a follow-up or use Stop. Drafts live in the current tab’s query cache and can expire when inactive. They are cleared on reload and sign-out.
- Open Changes for the last saved diff. Expand individual files, check the target branch and confirm a pull request. A closed or merged pull request stays closed. This client has no repository resync or automatic rebranch endpoint.
- Open Preview to request a fresh URL. Drag the divider, use the arrow keys or double-click to reset. Expand the pane, select a device width, refresh or open externally. On a phone swipe the panel title to the right or press Close.
- Use Cmd/Ctrl + K to search projects and the selected project’s conversations. Enter sends a task. Shift + Enter adds a line break. Escape closes a dialog or panel.

## Preview requirements

The backend starts the dev server and returns an isolated HTTPS preview URL. Browser controls cannot override E2B traffic policy, the dev server’s host allowlist, missing project files or a port conflict. If an error appears inside the frame, inspect the document request in DevTools and the backend’s preview response. A successful preview API request does not establish that the cross-origin page rendered successfully.

## Development

- `src/layouts` owns navigation, project selection and panel sizing.
- `src/features` groups UI, hooks and services by domain. The browser uses Axios for REST and EventSource for authenticated streams.
- `src/components/ui` contains shared controls and loading states. `src/styles` contains the dark theme and responsive styles.
- `src/index.ts` serves the SPA and proxies the public REST routes. The agent receives streams directly from the browser.

Run `bun run typecheck`, `bun run test` and `bun run build` in this folder. For a local visual check, run `bun tests/browser-fixture.ts` after building. The read-only fixture serves example data on 127.0.0.1 ports 4011 and 4012. Use the real development server to test authentication, writes, GitHub, E2B and agent execution.

`bun run start` starts the production Bun server. A separate static deployment of `dist` needs SPA fallback, an equivalent public REST proxy and HTTPS. Do not expose internal sandbox routes.

## Live smoke check

1. Sign in, connect a test repository and confirm it opens after import.
2. Send a task, add a follow-up while running and reload the conversation. Check that the saved reply and branch match.
3. Open preview twice, resize the panel and inspect assets in the preview’s new tab.
4. Review the diff before publishing. Use a disposable repository when testing the PR button. Verify the PR in GitHub.
5. Start another run, cancel it, then sign out and check that private routes require authentication.
