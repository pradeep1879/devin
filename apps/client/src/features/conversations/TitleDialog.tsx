import { useNavigate } from "react-router-dom";
import { Dialog, Failure } from "@/components/ui";
import { useTitle } from "./hooks";
import type { Conversation } from "./api";
import { useState } from "react";

export function TitleDialog({
  project,
  conversation,
  close,
}: {
  project: string;
  conversation?: Conversation;
  close: () => void;
}) {
  const action = useTitle(project, conversation);
  const navigate = useNavigate();
  const [title, setTitle] = useState(conversation?.title ?? "");
  return (
    <Dialog
      title={conversation ? "Rename conversation" : "New conversation"}
      close={close}
      busy={action.isPending}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!action.isPending && title.trim())
            action.mutate(title.trim(), {
              onSuccess: (c) => {
                close();
                if (!conversation) navigate("/conversations/" + c.id);
              },
            });
        }}
      >
        <label>
          Conversation title
          <input
            autoFocus
            required
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What are you working on?"
          />
        </label>
        <Failure error={action.error} />
        <button
          className="primary"
          disabled={!title.trim() || action.isPending}
        >
          {action.isPending
            ? "Saving…"
            : conversation
              ? "Save changes"
              : "Start conversation"}
        </button>
      </form>
    </Dialog>
  );
}
