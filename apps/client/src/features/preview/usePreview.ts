import { useMutation } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { start, touch } from "./service";
export function usePreview(id: string, visible: boolean) {
  const pendingLaunch = useRef(false);
  const [expired, setExpired] = useState<unknown>();
  const action = useMutation({ mutationFn: () => start(id) });
  const url = expired ? undefined : action.data;
  useEffect(() => {
    if (!url || !visible) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      timer = setTimeout(keepAlive, 5 * 60_000);
    }
    let pending = false;
    async function keepAlive() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        await touch(id, controller.signal);
        if (!controller.signal.aborted) schedule();
      } catch (reason) {
        if (!controller.signal.aborted) setExpired(reason);
      } finally {
        pending = false;
      }
    }
    function visibility() {
      clearTimeout(timer);
      void keepAlive();
    }
    document.addEventListener("visibilitychange", visibility);
    void keepAlive();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [url, visible, id]);
  return {
    url,
    error: expired || action.error,
    busy: action.isPending,
    launch: () => {
      if (pendingLaunch.current) return;
      pendingLaunch.current = true;
      setExpired(undefined);
      action.mutate(undefined, {
        onSettled: () => {
          pendingLaunch.current = false;
        },
      });
    },
  };
}
