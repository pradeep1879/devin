import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { listKey, threadKey } from "../conversations/hooks";
import { send, type Conversation, type Message } from "../conversations/api";
import { cancel, readStatus, terminal, watch, type Progress } from "./service";

export function singleFlight() {
  let busy = false;
  return async (action: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    try {
      await action();
    } finally {
      busy = false;
    }
  };
}

export function reconcile(client: QueryClient, c: Conversation, run: string) {
  client.setQueryData<Conversation>(threadKey(c.id), (old) =>
    old?.activeRunId === run ? { ...old, activeRunId: null } : old,
  );
  void client.invalidateQueries({ queryKey: threadKey(c.id) });
  void client.invalidateQueries({ queryKey: listKey(c.projectId) });
}

export function useRun(c: Conversation, lastRun?: string) {
  const client = useQueryClient();
  const key = threadKey(c.id);
  const run = c.activeRunId;
  const [progress, setProgress] = useState<Progress>();
  const previous = useQuery({
    queryKey: ["last-run", c.id, lastRun],

    enabled:
      !run &&
      !!lastRun &&
      (
        !progress ||
        !terminal(progress.status) ||
        progress.status === "FAILED"
      ),

    queryFn: ({ signal }) =>
      readStatus(c.id, lastRun!, signal),
  });
  const [uncertain, setUncertain] = useState(() =>
    client.getQueryData<string>(["uncertain", c.id]),
  );
  const [stopping, setStopping] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [sending, setSending] = useState(false);
  const once = useRef(singleFlight());
  const draftKey = ["draft", c.id];
  const [draft, setText] = useState(
    () => client.getQueryData<string>(draftKey) ?? "",
  );
  function setDraft(value: string) {
    setText(value);
    client.setQueryData(draftKey, value);
  }
  useEffect(() => {
    if (!run) return;
    setProgress({ status: "QUEUED" });
    return watch(c.id, run, uncertain === run, (next) => {
      setProgress(next);
      if (terminal(next.status)) {
        setUncertain(undefined);
        client.removeQueries({ queryKey: ["uncertain", c.id], exact: true });
        reconcile(client, c, run);
      }
    });
  }, [run, uncertain, client, c.id]);

  function submit() {
    if (!draft.trim() || sending || (run && stopping === run)) return;
    void once.current(async () => {
      setSending(true);
      setError(undefined);
      try {
        const receipt = await send(c.id, draft);
        // Supersede reads that started before the write.
        await Promise.all([
          client.cancelQueries({ queryKey: key, exact: true }),
          client.cancelQueries({ queryKey: [...key, "messages"] }),
        ]);
        if (!client.getQueryData(key)) return;
        if (client.getQueryData(draftKey) === draft) setDraft("");
        if (receipt.dispatch === "UNCONFIRMED") setUncertain(receipt.runId);
        client.setQueryData<Message[]>([...key, "messages"], (old = []) =>
          old.some((m) => m.id === receipt.message.id)
            ? old
            : [...old, receipt.message],
        );
        client.setQueryData<Conversation>(
          key,
          (old) => old && { ...old, activeRunId: receipt.runId },
        );
        void client.invalidateQueries({ queryKey: listKey(c.projectId) });
        // A follow-up can arrive just as a previous answer is committed.
        if (receipt.dispatch === "EXISTING_RUN")
          void client.invalidateQueries({ queryKey: [...key, "messages"] });
        void client.invalidateQueries({
          queryKey: key,
          exact: true,
          refetchType: "none",
        });
      } catch (reason) {
        setError(reason);
        void client.invalidateQueries({ queryKey: key });
      } finally {
        setSending(false);
      }
    });
  }
  async function stop() {
    if (!run || run === stopping) return;
    setStopping(run);
    setError(undefined);
    try {
      const result = await cancel(c.id, run);
      if (terminal(result.status)) {
        setProgress({ status: result.status });
        reconcile(client, c, run);
      }
    } catch (reason) {
      setStopping(undefined);
      setError(reason);
    }
  }
  const labels = {
    RUNNING: "Running",
    QUEUED: "Queued",
    COMPLETED: "Completed",
    FAILED: "Run failed",
    CANCELLED: "Cancelled",
  };
  const active = !!run;
  let status = "Ready";
  if (previous.data && terminal(previous.data.status)) {
    status = labels[previous.data.status];
  }
  if (active) status = "Connecting";
  if (progress && (active || terminal(progress.status)))
    status = progress.activity ?? labels[progress.status];
  if (active && stopping === run) status = "Stopping…";
  return {
    draft,
    setDraft,
    submit,
    stop,
    error,
    sending,
    active,
    stopping: active && stopping === run,
    status,

    failure:
      !active && status === labels.FAILED
        ? previous.data?.failure
        : undefined,

    text: active ? progress?.text : undefined,
    notice:
      active && uncertain === run && progress?.status !== "RUNNING"
        ? "Message saved. Checking dispatch…"
        : active && progress?.disconnected
          ? "Live stream disconnected. Checking run status…"
          : undefined,
  };
}
