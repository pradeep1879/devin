import { useState, memo, isValidElement, type ComponentProps } from "react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { Highlight, themes } from "prism-react-renderer";
import { Copy, Code2, WrapText } from "lucide-react";
import { toast } from "sonner";

export function CopyText({
  text,
  code = false,
}: {
  text: string;
  code?: boolean;
}) {
  const label = code ? "Copy code" : "Copy message";
  return (
    <button
      className="icon copy"
      aria-label={label}
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast.success(code ? "Code copied" : "Message copied", {
            id: "copied",
          });
        } catch {
          toast.error("Couldn’t copy. Select the text and copy it manually.");
        }
      }}
    >
      <Copy size={14} />
    </button>
  );
}

function Code({ children }: ComponentProps<"pre">) {
  const [wrap, setWrap] = useState(true);
  if (
    !isValidElement<ComponentProps<"code">>(children) ||
    typeof children.props.children !== "string"
  )
    return <pre>{children}</pre>;
  const code = children.props.children.replace(/\n$/, "");
  const language =
    children.props.className?.match(/language-([\w+.-]+)/)?.[1] || "text";
  return (
    <div className="codeblock">
      <header className="row">
        <Code2 />
        {language}
        <button
          className="icon push copy"
          title="Wrap lines"
          aria-label="Wrap lines"
          aria-pressed={wrap}
          onClick={() => setWrap(!wrap)}
        >
          <WrapText size={14} />
        </button>
        <CopyText text={code} code />
      </header>
      <pre tabIndex={0} className={wrap ? "wrap-lines" : ""}>
        <code>
          {code.length > 12000 || language === "text" ? (
            code
          ) : (
            <Highlight theme={themes.vsDark} code={code} language={language}>
              {({ tokens, getTokenProps }) =>
                tokens.map((line, i) => (
                  <span className="code-line" key={i}>
                    {line.map((token, j) => (
                      <span {...getTokenProps({ token })} key={j} />
                    ))}
                  </span>
                ))
              }
            </Highlight>
          )}
        </code>
      </pre>
    </div>
  );
}
const components = {
  pre: Code,
  img: ({ alt }: ComponentProps<"img">) => <span>{alt || "Image"}</span>,
  a: ({ href, children }: ComponentProps<"a">) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  table: ({ children }: ComponentProps<"table">) => (
    <div className="table-wrap">
      <table>{children}</table>
    </div>
  ),
};
const plugins = [gfm];
export const MessageBody = memo(function MessageBody({
  content,
}: {
  content: string;
}) {
  return (
    <div className="markdown">
      <Markdown remarkPlugins={plugins} components={components}>
        {content}
      </Markdown>
    </div>
  );
});
