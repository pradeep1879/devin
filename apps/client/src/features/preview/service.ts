import { apiClient } from "@/lib/api-client";
import { path } from "../conversations/api";
export async function start(id: string) {
  const { data } = await apiClient.post<{ previewUrl: string }>(
    path(id) + "/preview",
  );
  const url = new URL(data.previewUrl);
  if (url.protocol !== "https:" || url.origin === window.location.origin)
    throw new Error("An isolated HTTPS preview is required.");
  return url.href;
}
export const touch = (id: string, signal: AbortSignal) =>
  apiClient.post(path(id) + "/preview/touch", undefined, { signal });
