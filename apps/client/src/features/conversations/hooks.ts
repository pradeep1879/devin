import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  create,
  rename,
  conversations,
  detail,
  messages,
  type Conversation,
} from "./api";
export const listKey = (project: string) => ["conversations", project];
export const threadKey = (id: string) => ["thread", id];
export function useConversations(project: string) {
  return useQuery({
    queryKey: listKey(project),
    queryFn: ({ signal }) => conversations(project, signal),
    enabled: !!project,
    refetchInterval: (q) =>
      q.state.data?.some((c) => c.activeRunId) ? 15000 : false,
  });
}
export function useThread(id: string) {
  return useQuery({
    queryKey: threadKey(id),
    queryFn: ({ signal }) => detail(id, signal),
  });
}
export function useMessages(id: string) {
  return useQuery({
    queryKey: [...threadKey(id), "messages"],
    queryFn: ({ signal }) => messages(id, signal),
  });
}
export function useTitle(project: string, conversation?: Conversation) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (title: string) =>
      conversation ? rename(conversation.id, title) : create(project, title),
    onSuccess: (c) => {
      client.setQueryData(threadKey(c.id), c);
      void client.invalidateQueries({ queryKey: listKey(project) });
    },
  });
}
