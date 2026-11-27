import type { SessionUser } from "./common.types.ts";

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      validated?: unknown;
    }
  }
}

export {};
