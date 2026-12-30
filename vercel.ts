// Vercel evaluates this file at build time from the root of the Bun workspace.
function renderOrigin(name: string) {
  const value = process.env[name]?.trim();
  if (!value) return "";
  const url = new URL(value);
  if (
    url.protocol !== "https:" || !url.hostname.endsWith(".onrender.com") ||
    url.username || url.password || url.port || url.pathname !== "/" ||
    url.search || url.hash
  ) throw new Error(name + " must be an https://...onrender.com origin without a path");
  return url.origin;
}

const api = renderOrigin("RENDER_API_URL");
const agent = renderOrigin("RENDER_AGENT_URL");
if (Boolean(api) !== Boolean(agent)) throw new Error("Set both Render URLs together.");
if (api && api === agent) throw new Error("The API and agent must use different Render URLs.");

const stream = "/api/v1/conversations/:conversationId/runs/:runId/stream";
const publicApi = [
  "/api/auth/:path*",
  "/api/github/:path*",
  "/api/v1/auth/:path*",
  "/api/v1/projects/:path*",
  "/api/v1/conversations/:path*",
];


export const config = {
  framework: null,
  installCommand: "bun install --frozen-lockfile --ignore-scripts",
  buildCommand: "bash deploy/hosted/vercel-build.sh",
  outputDirectory: "apps/client/dist",
  headers: [
    {
      source: "/api/:path*",
      headers: [
        { key: "Cache-Control", value: "private, no-store" },
        { key: "x-vercel-enable-rewrite-caching", value: "0" },
      ],
    },
  ],
  rewrites: api && agent ? [
    // Match the authenticated stream before the broader conversation routes.
    { source: stream, destination: agent + stream },
    ...publicApi.map(source => ({ source, destination: api + source })),
    ...["/login", "/signup", "/github/setup", "/conversations/:id"].map(
      source => ({ source, destination: "/index.html" }),
    ),
  ] : [],
};
