import axios from "axios";

export const apiClient = axios.create({
  baseURL: "/api",
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const responseMessage = (
      error.response?.data as { message?: unknown } | undefined
    )?.message;
    if (typeof responseMessage === "string" && responseMessage.trim()) {
      return responseMessage;
    }
    if (error.response?.status === 401) {
      return "Your session expired. Sign in again and retry.";
    }
    if (error.response?.status === 403) {
      return "Access denied. Check your permissions.";
    }
    if (!error.response) {
      return "Could not reach the server. Check your connection and try again.";
    }
  }

  return error instanceof Error && error.message ? error.message : fallback;
}

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 401 &&
      typeof window !== "undefined"
    )
      window.dispatchEvent(new Event("session-expired"));
    return Promise.reject(error);
  },
);
