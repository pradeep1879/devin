import { useState } from "react";
import { toast } from "sonner";
import { Dialog, Failure, Spinner } from "@/components/ui";
import { useTitle } from "./hooks";
import type { Conversation } from "./api";
export function TitleDialog({
  conversation,
  close,
}: {
  conversation: Conversation;
  close: () => void;
}) {
  const action = useTitle(conversation.projectId, conversation);
  const [title, setTitle] = useState(conversation.title);
  return (
    <Dialog title="Rename conversation" close={close} busy={action.isPending}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && !action.isPending)
            action.mutate(title.trim(), {
              onSuccess: () => {
                toast.success("Conversation renamed");
                close();
              },
            });
        }}
      >
        <label className="field">
          Title
          <input
            required
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <Failure error={action.error} />
        <button
          className="btn primary"
          disabled={
            action.isPending ||
            !title.trim() ||
            title.trim() === conversation.title
          }
        >
          {action.isPending ? <Spinner /> : "Save changes"}
        </button>
      </form>
    </Dialog>
  );
}
