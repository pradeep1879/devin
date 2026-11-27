declare const __API_BASE_URL__: string | undefined;

// Build-time configuration supports deployed environments; local development
// defaults to the backend running on port 3001 beside the client.
export const apiBase = typeof __API_BASE_URL__ === "undefined"
  ? `${window.location.protocol}//${window.location.hostname}:3001`
  : __API_BASE_URL__;
