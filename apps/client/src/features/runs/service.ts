import { apiClient as api } from "@/lib/api-client";
import { agentOrigin } from "@/lib/config";
import { path } from "../conversations/api";
export type Status =
  "QUEUED" | "RUNNING" | "FAILED" | "COMPLETED" | "CANCELLED";
export type Snapshot =
  | { stage: "writing" | "saving"; text: string }
  | { stage: "tool"; tool: "bash" | "subagent" };
export type Progress = {
  status: Status;
  text?: string;
  activity?: string;
  disconnected?: boolean;
};
export function snapshot(previous: Progress, event: Snapshot): Progress {
  if (event.stage === "tool")
    return {
      ...previous,
      activity:
        event.tool === "bash" ? "Running a command" : "Working with a subagent",
    };
  return {
    ...previous,
    text: event.text,
    activity: event.stage === "saving" ? "Saving changes" : "Writing",
  };
}
const runPath = (id: string, run: string) => path(id) + "/runs/" + run;

export async function readStatus(
  id: string,
  run: string,
  signal: AbortSignal
) {
  const { data } = await api.get<{
    runId: string;
    status: Status;
    failure?: string;
  }>(
    runPath(id, run),
    { signal, timeout: 15000 }
  );

  if (data.runId !== run) {
    throw new Error("Unexpected run response");
  }

  return data;
}

export const cancel = async (id: string, run: string) =>
  (await api.post<{ id: string; status: Status }>(runPath(id, run) + "/cancel"))
    .data;
export const terminal = (status: Status) =>
  ["COMPLETED", "FAILED", "CANCELLED"].includes(status);
export function watch(
  id: string,
  run: string,
  unconfirmed: boolean,
  update: (value: Progress) => void,
  open = (url: string) => new EventSource(url, { withCredentials: true }),
) {
  const url = runPath(id, run);
  const controller = new AbortController();
  let source: EventSource | undefined;
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let progress: Progress = { status: "QUEUED" };
  function close() {
    controller.abort();
    source?.close();
    clearTimeout(timer);
  }
  function status(value: Status) {
    if (controller.signal.aborted) return;
    if (terminal(value)) {
      close();
      update({ status: value });
    } else if (value === "RUNNING" || value === "QUEUED") {
      if (value === "QUEUED" && progress.status === "RUNNING") return;
      progress = { ...progress, status: value };
      update(progress);
    }
  }
  async function check() {
    try {
      status((await readStatus(id, run, controller.signal)).status);
    } catch {
      /* A network failure will be retried by the polling loop. */
    }
  }
  async function recover() {
    await check();
    if (controller.signal.aborted) return;
    if (attempts < 4) timer = setTimeout(connect, 1000 * 2 ** attempts++);
    else {
      // keep polling even if the stream has been unavailable for a while
      attempts++;
      timer = setTimeout(attempts % 4 === 0 ? connect : recover, 8000);
    }
  }
  function connect() {
    const stream = open(agentOrigin + "/api" + url + "/stream");
    source = stream;
    stream.addEventListener("status", (e) => {
      if (stream !== source || controller.signal.aborted) return;
      let data;
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }
      if (data.runId !== run) return;
      progress = { ...progress, disconnected: false };
      status(data.status);
    });
    stream.addEventListener("preview", (e) => {
      if (stream !== source || controller.signal.aborted) return;
      try {
        progress = snapshot(progress, JSON.parse(e.data));
      } catch {
        return;
      }
      update(progress);
    });
    stream.onerror = () => {
      if (stream !== source || controller.signal.aborted) return;
      stream.close();
      source = undefined;
      progress = { ...progress, disconnected: true };
      update(progress);
      void recover();
    };
  }
  connect();
  if (unconfirmed) void check();
  return close;
}
