import { ExternalLink, MonitorPlay } from "lucide-react";
import { Failure } from "@/components/ui";
import type { usePreview } from "./usePreview";
export function Preview({
  preview,
}: {
  preview: ReturnType<typeof usePreview>;
}) {
  return preview.url ? (
    <>
      <a
        className="row p-3"
        href={preview.url}
        target="_blank"
        rel="noreferrer"
      >
        Open in new tab <ExternalLink />
      </a>
      <iframe
        title="Live project preview"
        sandbox="allow-scripts allow-forms allow-same-origin"
        referrerPolicy="no-referrer"
        src={preview.url}
      />
    </>
  ) : (
    <div className="empty">
      <MonitorPlay />
      <h2>Live preview</h2>
      <p>Run a Vite or Next.js dev server using npm or Bun.</p>
      <Failure error={preview.error} />
      <button disabled={preview.busy} onClick={preview.launch}>
        {preview.busy
          ? "Starting preview…"
          : preview.error
            ? "Retry preview"
            : "Start preview"}
      </button>
    </div>
  );
}
