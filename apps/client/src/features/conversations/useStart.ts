import { useRef, useState } from "react";
import {
  useMutation,
  useQueryClient,
  useIsMutating,
} from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { create, send } from "./api";
import { listKey, threadKey } from "./hooks";
import { getApiErrorMessage } from "@/lib/api-client";

export function titleFromPrompt(input: string) {
  const text =
    input.trim().split(/\r?\n/, 1)[0]?.replace(/\s+/g, " ").trim() ||
    "New conversation";
  return text.length <= 72
    ? text
    : text
        .slice(0, 69)
        .replace(/[\uD800-\uDBFF]$/, "")
        .replace(/\s+\S*$/, "")
        .trimEnd() + "…";
}

export function useStart(projectId: string) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const draftKey = ["new", projectId];
  const [draft, update] = useState(
    () => client.getQueryData<string>(draftKey) ?? "",
  );
  const sending = useRef(false);
  const busy = useIsMutating({ mutationKey: ["start", projectId] }) > 0;
  function setDraft(value: string) {
    update(value);
    client.setQueryData(draftKey, value);
  }
  const action = useMutation({
    mutationKey: ["start", projectId],
    mutationFn: async (content: string) => {
      const c = await create(projectId, titleFromPrompt(content));
      const key = threadKey(c.id);
      // once created, a retry belongs to this conversation
      client.setQueryData(key, c);
      client.setQueryData(["draft", c.id], content);
      client.removeQueries({ queryKey: draftKey, exact: true });
      try {
        const receipt = await send(c.id, content);
        client.setQueryData(key, { ...c, activeRunId: receipt.runId });
        client.setQueryData([...key, "messages"], [receipt.message]);
        client.removeQueries({ queryKey: ["draft", c.id], exact: true });
        if (receipt.dispatch === "UNCONFIRMED")
          client.setQueryData(["uncertain", c.id], receipt.runId);
      } catch (err) {
        toast.error(
          getApiErrorMessage(
            err,
            "Check the conversation before trying again.",
          ),
          {
            description: "Conversation created. Your draft is still available.",
          },
        );
      }
      void client.invalidateQueries({ queryKey: listKey(projectId) });
      return c;
    },
  });
  function submit() {
    if (sending.current || busy || !draft.trim()) return;
    sending.current = true;
    action.mutate(draft.trim(), {
      onSuccess: (c) => navigate("/conversations/" + c.id),
      onSettled: () => {
        sending.current = false;
      },
    });
  }
  return {
    draft,
    setDraft,
    submit,
    error: action.error,
    sending: busy || action.isPending,
  };
}
