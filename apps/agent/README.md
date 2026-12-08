# Agent

From `apps/agent`, run `bun run worker` to process BullMQ executions and
`bun run maintenance` to recover expired execution leases. The separate
`bun run start` command serves the Agent health endpoint.

The worker and maintenance process use the same `DATABASE_URL` as Backend.
The worker also uses `QUEUE_REDIS_URL` and `OPENROUTER_API_KEY`. Configure
`BACKEND_URL` and `AGENT_SECRET` for approval and sandbox requests. Agent
maintenance uses those settings when an expired workspace needs E2B cleanup.

Use `bun run check-types` and `bun run build` to verify all three entrypoints.
