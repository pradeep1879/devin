import type { AuthSession } from "@repo/auth";
import { findUserRunStatus } from "@repo/db";
import { z } from "zod";

import type { StatusEvent } from "./stream.types";

const uuid = z.string().uuid();

export async function getRunStatus(
  session: AuthSession,
  conversationId: string,
  runId: string,
  signal: AbortSignal
): Promise<StatusEvent | null> {
  signal.throwIfAborted();

  uuid.parse(conversationId);
  uuid.parse(runId);

  const run = await findUserRunStatus(
    session.user.id,
    conversationId,
    runId
  );

  signal.throwIfAborted();

  return run;
}