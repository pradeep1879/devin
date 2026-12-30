import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { GripVertical, Maximize2, Minimize2, X } from "lucide-react";
import { readPref, savePref, useNarrow } from "@/lib/preferences";

type Props = {
  chat: ReactNode;
  panel: ReactNode;
  name: string;
  close: () => void;
};
const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

export function Split({ chat, panel, name, close }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [ratio, setRatio] = useState(() =>
    clamp(Number(readPref("side")) || 0.5, 0.15, 0.85),
  );
  const [full, setFull] = useState(false);
  const [drag, setDrag] = useState(false);
  const small = useNarrow("(max-width: 759px)");
  const overlay = !!panel && (small || full || (width > 0 && width < 680));
  const max = Math.max(310, width - 340);
  const size = clamp(Math.round(width * ratio), 310, max);
  const gesture = useRef<{ x: number; y: number } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const visible = !!panel;
  useLayoutEffect(() => {
    const el = container.current!;
    const observe = new ResizeObserver(() => setWidth(el.clientWidth));
    observe.observe(el);
    setWidth(el.clientWidth);
    return () => observe.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!visible) {
      setFull(false);
      setDrag(false);
      return;
    }
    opener.current = document.activeElement as HTMLElement;
    return () => {
      opener.current?.focus({ preventScroll: true });
    };
  }, [visible]);
  useEffect(() => {
    if (overlay) back.current?.focus({ preventScroll: true });
  }, [overlay]);
  useEffect(() => {
    if (!visible) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (full && !small) setFull(false);
      else close();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [visible, full, small, close]);
  function resize(n: number) {
    if (!width) return;
    setRatio(clamp(n, 310, max) / width);
  }
  useEffect(() => {
    if (!drag) savePref("side", String(ratio));
  }, [drag, ratio]);
  return (
    <div ref={container} className={"split" + (drag ? " dragging" : "")}>
      <section className="chat" aria-label="Conversation" hidden={overlay}>
        {chat}
      </section>
      {visible && (
        <section
          aria-label={name}
          className={"inspector" + (overlay ? " expanded" : "")}
          style={{ width: overlay ? "100%" : size }}
        >
          {!overlay && (
            <div
              role="separator"
              tabIndex={0}
              aria-label="Resize panel"
              aria-orientation="vertical"
              title="Drag to resize · Double-click to reset"
              aria-valuemin={310}
              aria-valuemax={max}
              aria-valuenow={size}
              onPointerDown={(e) => {
                if (e.button === 0) {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDrag(true);
                }
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  resize(
                    container.current!.getBoundingClientRect().right -
                      e.clientX,
                  );
              }}
              onLostPointerCapture={() => setDrag(false)}
              onDoubleClick={() => setRatio(0.5)}
              onKeyDown={(e) => {
                const n = (
                  {
                    ArrowLeft: size + 32,
                    ArrowRight: size - 32,
                    Home: 310,
                    End: max,
                  } as Record<string, number>
                )[e.key];
                if (n !== undefined) {
                  resize(n);
                  e.preventDefault();
                }
              }}
            >
              <GripVertical size={14} />
            </div>
          )}
          <header
            className="panel-heading row"
            onTouchStart={(event) => {
              const t = event.touches[0];
              gesture.current =
                small && t && event.touches.length === 1
                  ? { x: t.clientX, y: t.clientY }
                  : null;
            }}
            onTouchEnd={(event) => {
              const t = event.changedTouches[0];
              const origin = gesture.current;
              gesture.current = null;
              if (
                origin &&
                t &&
                t.clientX - origin.x > 78 &&
                Math.abs(t.clientY - origin.y) < 42
              )
                close();
            }}
          >
            <strong className="grow">{name}</strong>
            {!small && (
              <button
                className="icon"
                onClick={() => setFull(!full)}
                aria-label={full ? "Restore split view" : "Expand panel"}
                title={full ? "Restore split view" : "Expand panel"}
              >
                {full ? <Minimize2 /> : <Maximize2 />}
              </button>
            )}
            <button
              className="icon"
              ref={back}
              title="Close panel (Esc)"
              aria-label="Close panel"
              onClick={close}
            >
              <X />
            </button>
          </header>
          {panel}
        </section>
      )}
    </div>
  );
}
