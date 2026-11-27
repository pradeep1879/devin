export interface ApiErrorResponse {
  error: string;
}

export function errorResponse(message: string): ApiErrorResponse {
  return { error: message };
}
