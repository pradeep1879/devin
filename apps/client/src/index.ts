import { serve } from "bun";
import index from "./index.html";

const backend = new URL(process.env.BACKEND_URL || "http://127.0.0.1:3005");
async function proxy(request: Request, server: Bun.Server<unknown>) {
  const url = new URL(request.url);
  // large repositories and cold sandbox starts can outlast bun's idle timeout
  const longRequest =
    (request.method === "POST" &&
      /^\/api\/v1\/(projects(\/import)?|conversations\/[^/]+\/(preview|pr))\/?$/.test(
        url.pathname,
      )) ||
    (request.method === "GET" &&
      /^\/api\/v1\/conversations\/[^/]+\/diff\/?$/.test(url.pathname));
  if (longRequest) server.timeout(request, 0);
  if (
    !/^\/api\/(auth|github|v1\/(projects|conversations))(\/|$)/.test(
      url.pathname,
    )
  )
    return new Response(null, { status: 404 });
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("accept-encoding", "identity");
  try {
    return await fetch(backend.origin + url.pathname + url.search, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
      signal: longRequest
        ? AbortSignal.any([request.signal, AbortSignal.timeout(7 * 60_000)])
        : request.signal,
    });
  } catch {
    return Response.json(
      { message: "Backend unavailable. Try again shortly." },
      { status: 502 },
    );
  }
}
const server = serve({
  port: Number(process.env.CLIENT_PORT ?? process.env.PORT ?? 3001),
  routes: { "/api/*": proxy, "/*": index },
  development: process.env.NODE_ENV !== "production" && {
    hmr: true,
    console: true,
  },
});
console.log("Cloud Agent", server.url);
