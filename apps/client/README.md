# Client

React + TypeScript project dashboard built with Bun, Tailwind CSS, React Router, TanStack Query, Axios, Better Auth, and Sonner.

Set `BUN_PUBLIC_API_URL` in `.env` to the Express backend origin when it is not `http://localhost:3001`. Set `CLIENT_PORT` when port 3000 is occupied. Run `bun run dev` from the monorepo root to start the client and backend together; if using a non-default client port, set `CLIENT_URL` in the backend environment to the same origin.

The dashboard supports email/password sign-in and registration, GitHub App installation and repository/branch selection, and folder uploads that preserve nested paths.
