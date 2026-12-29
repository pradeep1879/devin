import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import Markdown from "react-markdown";
import { Copy, ArrowDown, Layers, Terminal } from "lucide-react";
import { toast } from "sonner";
import type { Message } from "./api";

function Code({ children }: ComponentProps<"pre">) {
  const ref = useRef<HTMLPreElement>(null);
  return (
    <div className="codeblock">
      <button
        className="quiet"
        aria-label="Copy code"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(ref.current!.innerText);
            toast.success("Code copied");
          } catch {
            toast.error("Select the code to copy it manually.");
          }
        }}
      >
        <Copy />
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}
const components = {
  pre: Code,
  img: ({ alt }: ComponentProps<"img">) => <span>{alt}</span>,
  a: ({ href, children }: ComponentProps<"a">) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
};
export function Transcript({
  messages,
  text,
}: {
  messages: Message[];
  text?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (follow) el.scrollTop = el.scrollHeight;
  }, [messages, text, follow]);
  return (
    <div className="history">
      <div
        className="scroll"
        ref={ref}
        tabIndex={0}
        aria-label="Messages"
        onScroll={(e) => {
          const el = e.currentTarget;
          setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 72);
        }}
      >
        <div className="column">
          {!messages.length && !text && (
            <div className="empty">
              <Terminal />
              <h2>What should the agent work on?</h2>
              <p>Describe a change or ask a question about the code.</p>
            </div>
          )}
          {messages.map((m) => (
            <article key={m.id}>
              <h4 className="row">
                {m.role === "USER" ? (
                  "You"
                ) : (
                  <>
                    <Layers />
                    Cloud Agent
                  </>
                )}
                <small>
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </small>
              </h4>
              {m.role === "USER" || m.content.length > 150000 ? (
                <div className="plain">{m.content}</div>
              ) : (
                <Markdown components={components}>{m.content}</Markdown>
              )}
            </article>
          ))}
          {text && (
            <article>
              <h4 className="row">
                <Layers />
                Cloud Agent
              </h4>
              <div className="plain">{text}</div>
            </article>
          )}
        </div>
      </div>
      {!follow && (
        <button className="jump" onClick={() => setFollow(true)}>
          <ArrowDown />
          Jump to latest
        </button>
      )}
    </div>
  );
}
