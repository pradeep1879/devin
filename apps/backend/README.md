# Backend

Express API, Better Auth sessions, GitHub App repository access, projects, and local development uploads.

## Local setup

1. Copy `.env.example` to `.env` without replacing existing credentials. Set `BETTER_AUTH_SECRET` to a random value of at least 32 characters for production and stable local sessions; development generates an ephemeral secret if it is absent. Set `GITHUB_APP_ID`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_PRIVATE_KEY`, and `GITHUB_APP_SLUG` from the `cloud-agent-devin` GitHub App. The client ID and secret are passed only to Octokit's server side App authentication strategy; the installation flow uses the App ID and private key. Private keys may contain literal `\\n` sequences.
2. Set `DATABASE_URL` in `packages/db/.env`.
3. From the repository root, run `bun install`, then `bun run --cwd packages/db validate` and `bun run --cwd packages/db generate`.
4. Apply reviewed migrations to a reachable database with `bun run --cwd packages/db migrate-deploy`.
5. In GitHub App settings, set the Setup URL to `http://localhost:3000/github/setup`, enable the repository permissions the app needs, and keep webhook settings separate from this browser installation callback. Start both applications with `bun run dev`.

The backend uses port 3001 by default and the client uses port 3000. Local uploads are stored under `apps/backend/storage/` and are excluded from Git.

## API

- `GET /api/github/install` — returns the authenticated user's GitHub App installation URL and sets a signed, session-bound state cookie.
- `GET /api/github/setup` — direct GitHub setup callback for deployments configured with a backend Setup URL.
- `POST /api/github/callback` — validates the frontend setup callback against its state cookie, verifies the installation with GitHub, and links it to the Better Auth user.
- `GET /api/github/installations` — list the current user's installations.
- `DELETE /api/github/installations/:installationId` — remove the local association without uninstalling the GitHub App.
- `GET /api/github/status` — linked installation status.
- `GET /api/github/repositories?installationId=...` — repositories accessible to the selected installation; installation ownership is checked.
- `GET /api/github/repositories/:repositoryId/branches` — branches for a repository owned by the session user.
- `POST /api/github/connect` — validate a repository and branch and create a GitHub project.
- `GET|POST /api/projects`, `GET /api/projects/:projectId` — list, create, and read the current user's projects.
- `POST /api/uploads` — upload a folder as multipart files and create a project.
- `GET /api/uploads/:uploadId` — read upload metadata owned by the current user.
- Better Auth email/password routes are mounted under `/api/auth/*`.

Uploads are limited to 200 files, 25 MB per file, and 100 MB total. The browser sends nested relative paths; the backend rejects absolute paths and traversal segments.

## Manual GitHub flow check

1. Confirm `GITHUB_APP_SLUG=cloud-agent-devin` and the five GitHub App credentials are set in `apps/backend/.env`; keep their values private.
2. In the GitHub App settings, set the Setup URL to `http://localhost:3000/github/setup`, enable the setup URL redirect for updates, and grant repository metadata and contents read access.
3. Run `bun run dev` from the repository root and sign in to Cloud Agent.
4. Select **Connect GitHub**, install the app for a user or organization, and return to the setup page. Cloud Agent verifies the signed state and installation with GitHub.
5. Choose the connected account, filter/search repositories, select one and a branch, then select **Connect Repository**. Confirm the project appears in the workspace; the folder upload panel should remain available.
