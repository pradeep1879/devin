import { useEffect, useRef, type ReactNode } from "react";
import { Layers, X } from "lucide-react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "@/lib/api-client";
export function Brand() {
  return (
    <Link to="/" className="brand">
      <Layers size={25} />
      Cloud Agent
    </Link>
  );
}
export function Failure({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return error ? (
    <div role="alert">
      {getApiErrorMessage(error, "Something went wrong.")}{" "}
      {retry && (
        <button className="quiet" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  ) : null;
}
export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton" key={i} />
      ))}
    </div>
  );
}
export function Dialog({
  title,
  children,
  close,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>("input")?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="row justify-between mb-5">
        <h2>{title}</h2>
        <button
          className="quiet"
          aria-label="Close"
          disabled={busy}
          onClick={close}
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function date(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
