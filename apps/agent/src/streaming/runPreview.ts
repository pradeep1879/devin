import  { EventEmitter } from "node:events";
import type { ToolCall } from "../agent-loop/message.types"
import type { PreviewEvent, StatusEvent, StreamEvent } from "./stream.types";

const emitter = new EventEmitter();
const eventName = (runId: string) => `run:${runId}`
const previews = new Map<string, PreviewEvent>();
const THROTTLE_MS = 200;

export const getRunPreview = (
  runId: string
): PreviewEvent | undefined => {
  return previews.get(runId)
}

export const clearRunPreview = (runId: string): void => {
  previews.delete(runId);
}

export const createRunPreview = (runId: string) => {
  let text = "";
  let lastEmittedAt = 0;
  let pendingText: PreviewEvent | undefined;

  function emitPreview(preview: PreviewEvent) {
    const event: StreamEvent = { event: "preview", data: preview };
    emitter.emit(eventName(runId), event);
  }

  function flush(){
    if(!pendingText) return;
    const latest = pendingText;
    pendingText = undefined;
    emitPreview(latest)
  }

  function onText(fragment: string) {
    text += fragment;

    pendingText = { stage: "writing", text }

    previews.set(runId, pendingText)
    
    const now = Date.now();

    if(now - lastEmittedAt < THROTTLE_MS){
      return;
    }

    lastEmittedAt = now;

    flush();
  }

  function tool(name: ToolCall["name"]) {
    // send any words held back by throttling before changing the stage.
    flush();
    const preview: PreviewEvent = { stage: "tool", tool: name };
    previews.set(runId, preview);
    emitPreview(preview);
  }

  function saving() {
    // the saving event already carries the full text.
    pendingText = undefined;
    const preview: PreviewEvent = { stage: "saving", text };
    previews.set(runId, preview);
    emitPreview(preview);


  }
  return { onText, tool, saving }
}


export const publishRunStatus = (
  runId: string,
  status: StatusEvent["status"]
) => {
  const event: StreamEvent = {
    event: "status",
    data: {
      runId,
      status
    }
  }

  emitter.emit(eventName(runId), event)
}


export function subscribeToRun(
  runId: string,
  listener: (event: StreamEvent) => void
) {

  emitter.on(eventName(runId), listener);

  return function unsubscribe() {
    emitter.off(eventName(runId), listener);
  };
}