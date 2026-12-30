import { useEffect, useRef, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowRight,
  LoaderCircle,
  RotateCw,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "@/lib/api-client";

export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="mark"
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="currentColor"
    >
      <path d="M2 12 18 3l16 9-16 9zM2 19l4-2.3 12 6.7 12-6.7 4 2.3-16 9zM2 26l4-2.3 12 6.7 12-6.7 4 2.3-16 9z" />
    </svg>
  );
}
export function Brand() {
  return (
    <Link to="/" className="brand">
      <Mark />
      Cloud Agent
    </Link>
  );
}
export function Spinner({ size = 16 }: { size?: number }) {
  return <LoaderCircle aria-hidden="true" size={size} className="spin" />;
}
export function Failure({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return error ? (
    <div className="failure" role="alert">
      <AlertCircle />
      <span>{getApiErrorMessage(error, "Something went wrong.")}</span>
      {retry && (
        <button className="quiet small" onClick={retry}>
          <RotateCw />
          Retry
        </button>
      )}
    </div>
  ) : null;
}
export function Loading({
  rows = 3,
  kind = "list",
  label = "Loading",
}: {
  rows?: number;
  kind?: "list" | "chat" | "nav" | "page";
  label?: string;
}) {
  return (
    <div role="status" aria-label={label} className={"loading load-" + kind}>
      {Array.from({ length: rows }, (_, i) => (
        <div className="bones" key={i} aria-hidden="true">
          <i />
          <div>
            <i style={{ width: [64, 42, 77, 53][i % 4] + "%" }} />
            <i />
          </div>
          <i />
        </div>
      ))}
    </div>
  );
}
export function Splash() {
  return (
    <div className="splash">
      <Brand />
      <div
        className="progress-line"
        role="status"
        aria-label="Checking session"
      />
    </div>
  );
}
export function Dialog({
  title,
  children,
  close,
  busy = false,
  variant = "",
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  variant?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    const preferred = el.querySelector<HTMLElement>(
      "[data-focus],input:not([type=hidden])",
    );
    preferred?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={variant}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (!busy && e.target === ref.current) close();
      }}
    >
      <div className="dialog-body">
        {variant !== "drawer" && (
          <header className="row">
            <h2 className="grow">{title}</h2>
            <button
              type="button"
              className="icon"
              aria-label="Close"
              disabled={busy}
              onClick={close}
            >
              <X />
            </button>
          </header>
        )}
        {children}
      </div>
    </dialog>
  );
}
export function date(iso: string) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const min = Math.floor((Date.now() - t) / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return min + "m ago";
  if (min < 1440) return Math.floor(min / 60) + "h ago";
  return new Date(t).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(min >= 525600 ? { year: "numeric" } : {}),
  });
}
export function ShortcutHelp({ close }: { close: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" close={close}>
      <div className="keys">
        {[
          ["Find a project or conversation", "⌘ / Ctrl", "K"],
          ["New conversation", "⌘ / Ctrl", "Shift", "O"],
          ["Send a message", "Enter"],
          ["Insert a line break", "Shift", "Enter"],
          ["Close a panel or dialog", "Esc"],
          ["Resize a focused divider", "←", "→"],
        ].map(([action, ...keys]) => (
          <div className="row" key={action}>
            <span className="grow">{action}</span>
            {keys.map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </div>
        ))}
      </div>
    </Dialog>
  );
}
export function GoHome() {
  return (
    <Link className="btn" to="/">
      Go to projects <ArrowRight />
    </Link>
  );
}
