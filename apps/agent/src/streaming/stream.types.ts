export type PreviewEvent = 
  | {
      stage: "writing";
      text: string;
    } 
  | {
      stage: "tool";
      tool: "bash" | "subagent";
    }
  | {
      stage: "saving";
      text: string;
    } 


export type StatusEvent = {
  runId: string;

  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED"
}

export type StreamEvent = 
  | {
      event: "preview";
      data: PreviewEvent
    }
  | {
      event: "status";
      data: StatusEvent
    }