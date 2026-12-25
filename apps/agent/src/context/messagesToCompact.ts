import type { AgentMessageInput } from "../agent-loop/message.types";

import { parseAgentMessages } from "./parseAgentMessages";

type MessageRow = {
  sequence: number;
  role: AgentMessageInput["role"];
  content: unknown;
}

export const COMPACTION_THRESHOLD = Number(process.env.COMPACTION_THRESHOLD ?? 80_000);
const KEEP_RECENT_MESSAGES = 10;
export const MAX_SUMMARY_TOKENS = 3_000;


if(!Number.isSafeInteger(COMPACTION_THRESHOLD) || COMPACTION_THRESHOLD < 1) {
  throw new Error(
    "COMPACTION_THRESHOLD must be a positive integer"
  );
}

export const selectMessagesToCompact = (
  rows: readonly MessageRow[]
) => {
  if(rows.length < KEEP_RECENT_MESSAGES){
    return null;
  }
  const messages = parseAgentMessages(rows);

  //represents the array index of the first message we want to preserve.
  let keepForm = messages.length - KEEP_RECENT_MESSAGES; //arrays use zero based indexing.

  while(keepForm > 0 && messages[keepForm]?.role === "TOOL"){
    keepForm--;
  }

  const last = rows[keepForm - 1]; // we need to remember up to which database sequence we have summarized messages.

  if(!last) return null;

  const older = messages.slice(0, keepForm);

  const userLastMessage = messages.findLast(message => message.role === "USER") //we want to preserve the user's latest instruction exactly as they wrote it.

  /**
   * - does a user message exist?
    is that user message among the messages we are going to summarize.
   */
  const userMessageToKeep = userLastMessage && older.includes(userLastMessage) ? userLastMessage : null;

  if(userMessageToKeep && older.length === 1){
    return null;
  }

  return {
    messagesToSummarize: older,
    summaryThroughSequence: last.sequence,
    userMessageToKeep,
  }
}

