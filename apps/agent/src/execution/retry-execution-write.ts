export async function retryExecutionWrite<T>(
  save: () => Promise<T>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  try {
    return await save();
  } catch (error) {
    signal.throwIfAborted();
    const retryable =
      error instanceof Error &&
      (error.name === "TimeoutError" ||
        "code" in error ||
        ("statusCode" in error &&
          typeof error.statusCode === "number" &&
          error.statusCode >= 500 &&
          error.statusCode < 600));

    if (!retryable) throw error;

    // retry with the same input if the first write may have committed.
    return save();
  }
}
