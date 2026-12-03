export async function runExecution(input: {
  task: { instructions: string };
  signal: AbortSignal;
}): Promise<string> {
  // Stop before starting if the heartbeat already reported a lost lease.
  input.signal.throwIfAborted();

  // echo the task so we can see that the worker received the right job.
  return `Test reply from the agent worker.\n\nTask received: ${input.task.instructions}`;
}