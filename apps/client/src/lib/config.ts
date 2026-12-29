// Bun substitutes public variables at bundle time. An unset dev variable
// leaves the expression intact, and browsers have no process global.
function publicAgentOrigin() {
  try {
    return process.env.BUN_PUBLIC_AGENT_ORIGIN;
  } catch {
    return undefined;
  }
}
export const agentOrigin = new URL(
  publicAgentOrigin() || "http://localhost:3006",
).origin;
