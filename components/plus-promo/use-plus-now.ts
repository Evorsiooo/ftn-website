"use client";
import { useEffect, useState } from "react";
import { EMPTY_PLUS_NOW, type PlusNow } from "@/lib/plus-now-types";

const POLL_MS = 60_000;

/**
 * /api/plus/now, asked again every minute while the tab is visible and as soon as it is shown again,
 * so an open page notices a stream starting or ending. Fails quietly and keeps the last answer.
 */
export function usePlusNowPoll() {
  const [state, setState] = useState<{ data: PlusNow; loaded: boolean }>({ data: EMPTY_PLUS_NOW, loaded: false });

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      // no-store: the browser must not answer from its own cache with the previous state
      fetch("/api/plus/now", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((data: any) => {
          if (!cancelled) setState({ data: { ...EMPTY_PLUS_NOW, ...data }, loaded: true });
        })
        .catch(() => {
          if (!cancelled) setState((s) => ({ ...s, loaded: true }));
        });
    };
    const loadIfVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    const idle = (window as any).requestIdleCallback as ((cb: () => void) => number) | undefined;
    const start = idle ? idle(load) : window.setTimeout(load, 300);
    const timer = window.setInterval(loadIfVisible, POLL_MS);
    document.addEventListener("visibilitychange", loadIfVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", loadIfVisible);
      if (!idle) window.clearTimeout(start);
    };
  }, []);

  return state;
}
