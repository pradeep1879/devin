import { serve } from "bun";
import index from "./index.html";

const server = serve({
  port: Number(process.env.CLIENT_PORT ?? process.env.PORT ?? 3000),
  routes: {
    "/api/auth/*": proxyBackend,
    "/api/github/*": proxyBackend,
    "/api/v1/projects": proxyBackend,
    "/api/v1/projects/*": proxyBackend,

    // Serve index.html for all unmatched routes.
    "/*": index,

    "/api/hello": {
      GET() {
        return Response.json({
          message: "Hello, world!",
          method: "GET",
        });
      },
      PUT() {
        return Response.json({
          message: "Hello, world!",
          method: "PUT",
        });
      },
    },

    "/api/hello/:name": (req) => {
      const name = req.params.name;
      return Response.json({
        message: `Hello, ${name}!`,
      });
    },
  },

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

async function proxyBackend(request: Request): Promise<Response> {
  const upstreamUrl = new URL(request.url);
  upstreamUrl.protocol = "http:";
  upstreamUrl.hostname = "127.0.0.1";
  upstreamUrl.port = "3005";

  const upstreamRequest = new Request(upstreamUrl, request);
  upstreamRequest.headers.delete("host");
  return fetch(upstreamRequest);
}

console.log(`🚀 Server running at ${server.url}`);
