// The API and runner can start in either order on a new Render Blueprint.
import { prisma } from "../../packages/db/client";

try {
  const deadline = Date.now() + 120_000;
  while (true) {
    try {
      // This column appears in the last migration of the supplied project.
      await prisma.agentRun.findFirst({ select: { recoveryCount: true } });
      break;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
      if (Date.now() >= deadline || (code !== "P2021" && code !== "P2022")) {
        throw new Error("Agent database check failed (" + code + "). Check DATABASE_URL and the API migration logs.");
      }
      console.log("Waiting for the API to finish applying the database migrations.");
      await Bun.sleep(3000);
    }
  }
} finally {
  await prisma.$disconnect();
}
