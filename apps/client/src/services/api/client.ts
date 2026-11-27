import axios from "axios";
import { toast } from "sonner";
import { apiBase } from "../apiBase";

export const api = axios.create({
  baseURL: `${apiBase}/api`,
  withCredentials: true,
  timeout: 30_000,
});

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isCancel(error)) return Promise.reject(error);
    if (axios.isAxiosError(error)) {
      const message = error.response?.data?.error ?? error.message ?? "Request failed";
      if (error.response?.status !== 401) toast.error(message);
    }
    return Promise.reject(error);
  },
);
