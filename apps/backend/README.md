# backend

To install dependencies:

```bash
bun install
```

To run:

```bash
bun run index.ts
```

To type check:

```bash
bun check
```

Run `bun fmt` to format the code.

This project was created using `bun init` in bun v1.4.4. [Bun](https://bun.com) is a fast all-in-one JavaScript runtime.

## Authentication

The Express server mounts Better Auth at `/api/auth/*`; email/password, Google, GitHub, logout, and session endpoints are handled by Better Auth. The current-user API is `GET /api/v1/auth/me` and requires a valid session cookie. Set `BETTER_AUTH_SECRET` to a random value of at least 32 characters, keep provider client secrets on the backend, and set `BETTER_AUTH_URL` and `CLIENT_URL` to the public backend and frontend origins.

For local development, configure the OAuth providers as follows:

- Google authorized JavaScript origin: `http://localhost:3001`
- Google callback: `http://localhost:3005/api/auth/callback/google`
- GitHub App homepage: `http://localhost:3001`
- GitHub App callback: `http://localhost:3005/api/auth/callback/github`
- GitHub App account permission: **Email addresses — Read-only** (used to select a verified sign-in email)

Locally, the backend defaults to `http://localhost:3005` and the frontend to `http://localhost:3001` (`CLIENT_PORT` can change the frontend port). The client serves auth requests through a same-origin proxy to the local backend.

## GitHub App integration

Configure `GITHUB_APP_SLUG`, `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN` in `apps/backend/.env`. The GitHub App private key may use escaped `\\n` sequences. The webhook secret is used exactly as configured, including any intentional whitespace.

Set the GitHub App Setup URL to the public backend origin followed by `/api/github/setup` (for example, your active Cloudflare Tunnel URL plus that path). The backend redirects GitHub's GET callback to the client setup page. For local development, `CLIENT_URL` should point to `http://localhost:3001`. Set the Webhook URL to the public backend origin followed by `/api/github/webhook`, and configure the same webhook secret in GitHub and the backend environment. Initial installs and updates started from Cloud Agent validate the one-time state; update callbacks without a state are accepted only for an installation already owned by the signed-in Cloud Agent user and are refreshed against GitHub's API. The sign-in OAuth callback remains `/api/auth/callback/github` and serves a separate purpose.

The backend exposes authenticated `GET /api/github/install`, `POST /api/github/setup`, `GET /api/github/installations`, and `GET /api/github/repositories` routes, plus the signed `POST /api/github/webhook` receiver. Installation state is stored in Upstash Redis for ten minutes and consumed once. Webhook repository updates reconcile against GitHub's paginated installation API; inaccessible repository rows are retained so existing project references remain valid.

Run the focused integration checks with `bun test` from `apps/backend`. Validate and generate the Prisma client from the repository root with `bun run --filter @repo/db validate` and `bun run --filter @repo/db generate`. Apply the included migration with the normal database migration workflow before serving the installation and repository APIs.

## Conversations and runs

All routes require the existing Better Auth session cookie and check project ownership.

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/v1/projects/:projectId/conversations` | Create a conversation with `{ "title": "My task" }` |
| GET | `/api/v1/projects/:projectId/conversations` | List project conversations |
| GET | `/api/v1/conversations/:conversationId` | Read metadata and message/run counts |
| GET | `/api/v1/conversations/:conversationId/messages` | Read visible messages, newest first |
| POST | `/api/v1/conversations/:conversationId/messages` | Save a message and queue a run |
| GET | `/api/v1/runs/:runId` | Read run status, budgets, counts, and latest root attempt |

Lists accept `limit` (default 20, maximum 100) and `cursor`. Use `pagination.nextCursor` for the next page. Message cursors must belong to the requested conversation. Responses exclude private model history and internal counters; run token budgets and monetary amounts are serialized as strings.

Before submitting the first message, create a versioned `AgentDefinition` with a valid `model`, nonempty `systemPrompt`, and `defaultBudgets` (an empty object uses the server ceilings). Set `MAIN_AGENT_DEFINITION_ID` to its ID, or use the definition name `main` to select its latest version. A conversation keeps its original main agent definition for later turns. Missing configuration returns `503` without saving partial work. The optional `RUN_MAX_*` ceilings are documented in `.env.example`; definition defaults can lower them.

Submit messages with:

```json
{
  "clientMessageId": "a-UUID-generated-by-the-client",
  "text": "Build authentication"
}
```

Keep the same `clientMessageId` when retrying the same text. A new submission returns `202`; an accepted retry returns `200` with the original IDs. Reusing the key for different text, submitting new work while a run is active, or submitting to an archived conversation/project returns `409`.

Submission locks the owned conversation and atomically saves the user message, main agent/workspace bootstrap when needed, run, root task, execution, `run.queued` event, and outbox record. The API performs no model calls or sandbox provisioning. The dispatcher and worker must consume the outbox work to advance a queued run.

Run unit checks with `bun test ./test/unit`. The tests in `test/integration/conversation-runs.test.ts` additionally cover real PostgreSQL locking, concurrent retries, rollback, and authenticated HTTP routes. They are skipped unless `RUN_DISPOSABLE_DB_TESTS=1` and both `CONVERSATION_TEST_DATABASE_URL` and `DATABASE_URL` explicitly point to the same disposable database with the Prisma schema installed. Never use the normal development or production database for these tests.

## Execution ownership

Backend accepts authenticated conversation messages, creates executions, and
dispatches PostgreSQL outbox events to BullMQ. The Agent worker claims those
jobs and saves execution data with the shared Prisma client. Backend still serves
run and message reads and handles user approvals, Git workspaces, and E2B
preparation, checkpointing, stop, and cleanup.

Run expired-lease maintenance with `bun run maintenance` from `apps/agent`.
Set the same `DATABASE_URL` for both applications. Backend no longer needs
`AGENT_URL`. To include the real BullMQ integration tests on a disposable
Redis instance, set `DELEGATION_TEST_REDIS_URL` to the same URL as
`QUEUE_REDIS_URL` in addition to the disposable PostgreSQL settings above.
