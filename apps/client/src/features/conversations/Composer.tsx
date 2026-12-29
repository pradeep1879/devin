import { ArrowUp, Square } from "lucide-react";
import type { useRun } from "../runs/useRun";
import { Failure } from "@/components/ui";
export function Composer({
  run,
  disabled,
}: {
  run: ReturnType<typeof useRun>;
  disabled: boolean;
}) {
  return (
    <div className="column foot">
      <Failure error={run.error} />
      {run.status === "Run failed" && (
        <p className="mb-2">
          The run failed. Review saved changes or send a new instruction to try
          again.
        </p>
      )}
      {run.notice && <small role="status">{run.notice}</small>}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled) run.submit();
        }}
      >
        <textarea
          aria-label="Message"
          placeholder={
            run.active ? "Send a follow-up…" : "Message Cloud Agent…"
          }
          value={run.draft}
          readOnly={run.sending}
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
        <div className="row">
          <small className="grow">Shift + Enter for a new line</small>
          {run.active && (
            <button type="button" disabled={run.stopping} onClick={run.stop}>
              <Square size={12} />
              {run.stopping ? "Stopping…" : "Stop"}
            </button>
          )}
          <button
            className="primary"
            aria-label="Send message"
            disabled={
              disabled || !run.draft.trim() || run.stopping || run.sending
            }
          >
            {run.sending ? "Sending…" : <ArrowUp />}
          </button>
        </div>
      </form>
    </div>
  );
}
