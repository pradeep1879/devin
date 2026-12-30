import { apiClient } from "@/lib/api-client";
import { path } from "../conversations/api";
export async function start(id: string) {
  const { data } = await apiClient.post<{ previewUrl: string }>(
    path(id) + "/preview",
  );
  return validatePreview(data.previewUrl, window.location.origin);
}
export function validatePreview(value: string, clientOrigin: string) {
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    url.protocol !== "https:" ||
    url.origin === clientOrigin
  )
    throw new Error("An isolated HTTPS preview is required.");
  return url.href;
}
export const touch = (id: string, signal: AbortSignal) =>
  apiClient.post(path(id) + "/preview/touch", undefined, { signal });
