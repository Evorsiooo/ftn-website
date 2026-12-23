"use client";
import { useEffect, useState } from "react";
import type { RadioSource } from "./use-radio-player";

/** The radio bucket's public domain (see lib/radio/store.ts). */
export const RADIO_FILES = "https://radio-files.euno.cc";
const POLL_MS = 20_000;

/**
 * Where the radio's sound comes from right now (the AutoDJ, or Icecast while
 * an OBS show is live) and whether the radio is closed. Read from
 * radio/live.json in the radio bucket, which the website writes when the radio
 * is opened or closed and the every-minute cron keeps up to date
 * (lib/radio/live.ts), so checking it costs the website no requests. Only
 * polled while [enabled]. [closed] is null until it has been read.
 */
export function useRadioSource(enabled: boolean): { source: RadioSource; closed: boolean | null } {
  const [state, setState] = useState<{ source: RadioSource; closed: boolean | null }>({ source: "autodj", closed: null });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const check = () =>
      fetch(`${RADIO_FILES}/radio/live.json?t=${Date.now()}`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ live?: boolean; closed?: boolean }>) : null))
        .then((body) => {
          if (!alive) return;
          const source: RadioSource = body?.live ? "icecast" : "autodj";
          // a file without the flag says nothing: the site's settings decide
          const closed = typeof body?.closed === "boolean" ? body.closed : null;
          setState((s) => (s.source === source && s.closed === closed ? s : { source, closed }));
        })
        .catch(() => {});
    void check();
    const timer = setInterval(check, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [enabled]);
  return state;
}
