import {
  useLayoutEffect,
  useRef,
  useState,
  useDeferredValue,
  memo,
} from "react";
import {
  FileDiff,
  ArrowDown,
  CheckCheck,
  CircleAlert,
  CircleStop,
  Network,
  Terminal,
} from "lucide-react";
import { Mark, Spinner } from "@/components/ui";
import { CopyText, MessageBody } from "./MessageBody";
import type { Message } from "./api";
const Entry = memo(function Entry({ message: m }: { message: Message }) {
  const user = m.role === "USER";
  return (
    <article className={user ? "message mine" : "message reply"}>
      <header className="row">
        {!user && <Mark size={20} />}
        <strong>{user ? "You" : "Cloud Agent"}</strong>
        <time
          dateTime={m.createdAt}
          title={new Date(m.createdAt).toLocaleString()}
        >
          {new Date(m.createdAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
        <CopyText text={m.content} />
      </header>
      {user ? (
        <p className="bubble">{m.content}</p>
      ) : (
        <MessageBody content={m.content} />
      )}
    </article>
  );
});
function Activity({ status, active, failure }: { status: string; active: boolean, failure?: string }) {
  if (!active && !["Completed", "Cancelled", "Run failed"].includes(status))
    return null;
  const failed = status === "Run failed";
  return (
    <div
      className={"row activity" + (active ? " live" : failed ? " red" : "")}
      role="status"
    >
      {active ? (
        status.includes("command") ? (
          <Terminal />
        ) : status.includes("subagent") ? (
          <Network />
        ) : (
          <Spinner size={15} />
        )
      ) : failed ? (
        <CircleAlert />
      ) : status === "Cancelled" ? (
        <CircleStop />
      ) : (
        <CheckCheck />
      )}
      <span>
        
      {failed
        ? failure || "Run failed. You can send a follow-up to try again."
        : status}
    </span>
      {active && (
        <div className="dots">
          <i />
          <i />
          <i />
        </div>
      )}
    </div>
  );
}
export function Transcript({
  messages,
  text,
  status,
  failure,
  active,
  onReview,
}: {
  messages: Message[];
  text?: string;
  status: string;
  failure?: string;
  active: boolean;
  onReview?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const live = useDeferredValue(text);

  console.log("failure from client", failure);
  
  useLayoutEffect(() => {
    const box = ref.current!;
    if (!follow) return;
    const move = () => {
      box.scrollTop = box.scrollHeight;
    };
    move();
    const observer = new ResizeObserver(move);
    observer.observe(box);
    observer.observe(column.current!);
    return () => observer.disconnect();
  }, [follow]);
  return (
    <div className="transcript">
      <div
        className="log"
        ref={ref}
        onScroll={(e) => {
          const box = e.currentTarget;
          if (box.clientHeight)
            setFollow(box.scrollHeight - box.scrollTop - box.clientHeight < 64);
        }}
      >
        <div className="messages" ref={column}>
          {!messages.length && !active && (
            <div className="empty">
              <Mark size={32} />
              <h2>Start the conversation</h2>
              <p>
                Describe your task below. The agent will work on this branch.
              </p>
            </div>
          )}
          {messages.map((message) => (
            <Entry key={message.id} message={message} />
          ))}
          {active && (
            <article className="message reply">
              <header className="row">
                <Mark size={20} />
                <strong>Cloud Agent</strong>
              </header>
              {live && <MessageBody content={live} />}
            </article>
          )}
          <div className="row after-answer">
            <Activity status={status} active={active} />
            {onReview && (
              <button className="quiet small" onClick={onReview}>
                <FileDiff />
                Review changes
              </button>
            )}
          </div>
        </div>
      </div>
      {!follow && (
        <button className="btn small jump" onClick={() => setFollow(true)}>
          <ArrowDown />
          Jump to latest
        </button>
      )}
    </div>
  );
}
