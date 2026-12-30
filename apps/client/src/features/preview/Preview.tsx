import { useState, useEffect } from "react";
import {
  ExternalLink,
  Monitor,
  Smartphone,
  Tablet,
  RefreshCw,
  MonitorPlay,
} from "lucide-react";
import { Failure, Spinner } from "@/components/ui";
import type { usePreview } from "./usePreview";

const sizes = [
  { label: "Fit panel", icon: Monitor, width: 0 },
  { label: "Tablet", icon: Tablet, width: 768 },
  { label: "Phone", icon: Smartphone, width: 390 },
];
export function Preview({
  preview: p,
}: {
  preview: ReturnType<typeof usePreview>;
}) {
  const [width, setWidth] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [slow, setSlow] = useState(false);
  const url = p.url;
  useEffect(() => {
    setLoaded(false);
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 15000);
    return () => clearTimeout(timer);
  }, [url, p.busy]);
  if (!url)
    return (
      <div className="empty preview-empty">
        {p.busy ? (
          <>
            <Spinner size={30} />
            <h2>Starting preview</h2>
            <p role="status">
              {slow
                ? "Still waiting for the development server. A first install may take a few minutes."
                : "Preparing the sandbox and checking dependencies…"}
            </p>
            <div className="progress-line" />
          </>
        ) : (
          <>
            <MonitorPlay />
            <h2>Preview unavailable</h2>
            <Failure error={p.error} />
            <p>
              Preview needs a supported Vite or Next.js project. Check the
              project folder and server port if startup fails.
            </p>
            <button className="btn" onClick={p.launch}>
              <RefreshCw />
              Retry preview
            </button>
          </>
        )}
      </div>
    );
  return (
    <>
      <div className="preview-tools row">
        <div className="row devices" role="group" aria-label="Preview width">
          {sizes.map(({ label, icon: Icon, width: w }) => (
            <button
              className="icon"
              key={label}
              aria-label={label}
              title={label + (w ? " · up to " + w + "px" : "")}
              aria-pressed={w === width}
              onClick={() => setWidth(w)}
            >
              <Icon />
            </button>
          ))}
        </div>
        <span className="cut address grow" title={url}>
          {new URL(url).hostname}
        </span>
        <button
          className="icon"
          title="Refresh preview"
          aria-label="Refresh preview"
          onClick={p.launch}
        >
          <RefreshCw />
        </button>
        <a
          className="icon"
          href={url}
          target="_blank"
          rel="noreferrer"
          title="Open in new tab"
          aria-label="Open in new tab"
        >
          <ExternalLink />
        </a>
      </div>
      {!loaded && (
        <div className="frame-wait row">
          <Spinner />
          {slow ? "Still loading. Try opening in a new tab." : "Loading page…"}
        </div>
      )}
      <div className="preview-canvas">
        <iframe
          style={{ maxWidth: width || "100%" }}
          onLoad={() => setLoaded(true)}
          title="Live project preview"
          sandbox="allow-scripts allow-forms allow-same-origin"
          referrerPolicy="no-referrer"
          src={url}
        />
      </div>
    </>
  );
}
