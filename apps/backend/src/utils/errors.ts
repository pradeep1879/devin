export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly expose = true,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Bad request") { super(400, message); }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required") { super(401, message); }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden") { super(403, message); }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found") { super(404, message); }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict") { super(409, message); }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = "Request payload is too large") { super(413, message); }
}

export class TooManyRequestsError extends AppError {
  constructor(message = "Too many requests") { super(429, message); }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Service temporarily unavailable") { super(503, message); }
}

export class InternalServerError extends AppError {
  constructor(message = "Internal server error") { super(500, message, false); }
}
