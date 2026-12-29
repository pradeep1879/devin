# Cloud Agent client

Run `bun install` from the repository root. In `apps/client`, configure the variables in `.env.example` as needed and run `bun run dev`. Open http://localhost:3001 using the same hostname as the backend and agent.

- `CLIENT_PORT` sets the Bun listener port.
- `BACKEND_URL` sets the server-side REST proxy origin. The client forwards auth, GitHub, project and conversation requests. Internal sandbox routes are excluded.
- `BUN_PUBLIC_AGENT_ORIGIN` is public and compiled into the browser bundle. It must point at the agent service. Restart or rebuild after changing it. Both services need a matching `CLIENT_URL` and the same Better Auth session configuration. Direct streaming requires a cookie valid on the agent hostname. Use HTTPS in production.

Use `bun run start` for the production Bun server. The separate `bun run build` command writes static assets to `dist`. A static deployment needs SPA fallback for browser routes and the same public API proxy rules.

## Verification

Run `bun run typecheck`, `bun run test` and `bun run build`. After building, `bun tests/browser-fixture.ts` serves the production assets with isolated test data on 127.0.0.1 ports 4011 (projects and chat) and 4012 (empty home). The fixture server rejects writes. Use a real test account to exercise writes and live services.
