"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { usePlusNow } from "./plus-now-context";

/**
 * The homepage hero is drawn on the server, so an open page has to ask for it again when a stream starts or ends.
 * `shownLiveId` is the live stream the hero was drawn with, if any.
 */
export function HomeLiveRefresh({ shownLiveId }: { shownLiveId: string | null }) {
  const router = useRouter();
  const { data, loaded } = usePlusNow();
  const key = loaded ? data.live.map((v) => v.id).sort().join(",") : null;
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (key === null) return;
    const ids = key.split(",").filter(Boolean);
    const changed =
      last.current === null
        ? shownLiveId
          ? !ids.includes(shownLiveId)
          : ids.length > 0
        : last.current !== key;
    last.current = key;
    if (changed) router.refresh();
  }, [key, shownLiveId, router]);

  return null;
}
