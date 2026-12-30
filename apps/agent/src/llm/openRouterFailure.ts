export class OpenRouterFailure extends Error {}

type Detail = {
  code?: string | number;
  message?: string;
};

export function modelError(error: unknown, signal: AbortSignal) {
  signal.throwIfAborted();

  const e = (error ?? {}) as Detail & {
    statusCode?: number;
    status?: number;
    error?: Detail;
    rawValue?: { error?: Detail };
  };

  const detail = e.error ?? e.rawValue?.error ?? e;
  const http = Number(e.statusCode ?? e.status);

  const code = http >= 400 ? http : Number(detail.code);

  const limit =
    code === 429 || detail.code === "rate_limit_exceeded";

  if (
    limit &&
    /per[- ]day|daily limit|daily request limit/i.test(
      detail.message ?? ""
    )
  ) {
    return new OpenRouterFailure("OR_DAILY");
  }

  if (limit) {
    return new OpenRouterFailure("OR_429");
  }

  if (code >= 500 && code < 600) {
    return new OpenRouterFailure("OR_DOWN");
  }

  if ([400, 401, 402, 403, 404, 408].includes(code)) {
    return new OpenRouterFailure("OR_" + code);
  }

  return new OpenRouterFailure("OR_ERROR");
}

export async function* modelStream<T>(
  stream: AsyncIterable<T>,
  signal: AbortSignal
) {
  try {
    yield* stream;
  } catch (error) {
    throw modelError(error, signal);
  }
}