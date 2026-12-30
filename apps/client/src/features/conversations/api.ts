import { apiClient as api } from "@/lib/api-client";
export type Conversation = {
  id: string;
  projectId: string;
  title: string;
  activeRunId: string | null;
  branchName?: string;
  baseCommit: string | null;
  currentCommit: string | null;
  updatedAt: string;
  prNumber: number | null;
  prUrl: string | null;
};
export type Message = {
  id: string;
  runId: string;
  role: "USER" | "ASSISTANT";
  content: string;
  createdAt: string;
};
export type Receipt = {
  message: Message;
  runId: string;
  dispatch: "EXISTING_RUN" | "ENQUEUED" | "UNCONFIRMED";
  isNewRun: boolean;
};
export const path = (id: string) => "/v1/conversations/" + id;
const collection = (project: string) =>
  "/v1/projects/" + project + "/conversations";
export const conversations = async (project: string, signal: AbortSignal) =>
  (await api.get<Conversation[]>(collection(project), { signal })).data;
export const create = async (project: string, title: string) =>
  (await api.post<Conversation>(collection(project), { title })).data;
export const detail = async (id: string, signal: AbortSignal) =>
  (await api.get<Conversation>(path(id), { signal })).data;
export const rename = async (id: string, title: string) =>
  (await api.patch<Conversation>(path(id), { title })).data;
export const messages = async (id: string, signal: AbortSignal) =>
  (await api.get<Message[]>(path(id) + "/messages", { signal })).data;
export const send = async (id: string, content: string) =>
  (await api.post<Receipt>(path(id) + "/messages", { content })).data;
