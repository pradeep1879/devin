export class SandboxRequestError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;

  constructor(
    path: string,
    status: number | undefined,
    code?: string
  ) {
    super(
      `Sandbox ${path} failed (${status ?? code ?? "network error"})`
    );

    this.name = "SandboxRequestError";
    this.status = status;
    this.code = code;
  }
}