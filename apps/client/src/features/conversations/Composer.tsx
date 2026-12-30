import { useLayoutEffect, useRef } from "react";
import { ArrowUp, GitBranch, Square, CornerDownLeft } from "lucide-react";
import type { useRun } from "../runs/useRun";
import type { useStart } from "./useStart";
import { Failure, Spinner } from "@/components/ui";

export function Composer({
  run,
  disabled = false,
  branch,
}: {
  run: ReturnType<typeof useRun> | ReturnType<typeof useStart>;
  disabled?: boolean;
  branch?: string | null;
}) {
  const chat = "active" in run ? run : null;
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = input.current!;
    field.style.height = "auto";
    field.style.height = field.scrollHeight + "px";
  }, [run.draft]);
  const locked = disabled || run.sending || chat?.stopping;
  return (
    <div className="composer-wrap">
      <Failure error={run.error} />
      {chat?.notice && (
        <p role="status" className="notice">
          {chat.notice}
        </p>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (!locked) run.submit();
        }}
      >
        <textarea
          aria-label="Message"
          id="task-input"
          ref={input}
          rows={1}
          value={run.draft}
          readOnly={run.sending}
          aria-busy={run.sending}
          placeholder={
            chat?.active
              ? "Send a follow-up while the agent works…"
              : chat
                ? "Ask a follow-up or describe another change…"
                : "Describe a task, ask a question, or paste an error…"
          }
          onChange={(e) => run.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229
            ) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="row compose-tools">
          <span
            className="context row"
            title={branch || "A branch will be created for this conversation"}
          >
            <GitBranch size={14} />
            <code className="cut">{branch || "New branch"}</code>
          </span>
          <small className="send-hint push">
            Shift <CornerDownLeft size={12} /> for a new line
          </small>
          {chat?.active && (
            <button
              type="button"
              className="btn small stop"
              disabled={chat.stopping}
              onClick={chat.stop}
            >
              {chat.stopping ? (
                <Spinner />
              ) : (
                <Square size={10} fill="currentColor" />
              )}
              {chat.stopping ? "Stopping…" : "Stop"}
            </button>
          )}
          <button
            className="primary btn send"
            title="Send message (Enter)"
            aria-label="Send message"
            disabled={locked || !run.draft.trim()}
          >
            {run.sending ? (
              <Spinner />
            ) : (
              <ArrowUp size={19} strokeWidth={2.2} />
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
