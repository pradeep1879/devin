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
