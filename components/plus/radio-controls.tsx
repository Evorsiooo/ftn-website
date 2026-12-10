"use client";
// Radio controls shared by the radio page, the player bar, full screen and Home's radio row.
import { useEffect } from "react";
import { useRadio } from "@/components/radio/radio-provider";
import { loadStationModule } from "@/components/radio/use-radio-player";
import { gainFromPercent, sliderPercent } from "@/lib/radio/volume";
import * as I from "./icons";

/** Listen, which becomes Stop. There's no pause: the radio is the same for everyone, and Listen rejoins it live. */
export function ListenButton({ big = true }: { big?: boolean }) {
  const r = useRadio();
  const on = r.status !== "idle" && r.status !== "error" && r.status !== "off-air";
  const busy = r.status === "connecting" || r.status === "reconnecting" || r.status === "buffering";
  // Fetch the AutoDJ engine while the page is idle, so pressing Listen doesn't wait for the download.
  useEffect(() => {
    const go = () => void loadStationModule().catch(() => {});
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(go, { timeout: 3000 });
      return () => cancelIdleCallback(id);
    }
    const t = setTimeout(go, 1500);
    return () => clearTimeout(t);
  }, []);
  return on ? (
    <button className={`btn main fixw${big ? " lg" : ""}`} onClick={r.stop} aria-busy={busy}>
      {busy ? <I.Spinner /> : <I.Stop />}
      {busy ? "Loading" : "Stop"}
    </button>
  ) : (
    <button className={`btn main fixw${big ? " lg" : ""}`} onClick={() => r.play()}>
      <I.Play />
      Listen
    </button>
  );
}

export function Volume() {
  const r = useRadio();
  const v = sliderPercent(r.muted ? 0 : r.volume);
  return (
    <label className="vol">
      <button type="button" className="volbtn" aria-label={r.muted ? "Unmute" : "Mute"} onClick={r.toggleMute}>
        {r.muted || v === 0 ? <I.VolOff /> : <I.Vol />}
      </button>
      <input type="range" min={0} max={100} value={v} aria-label="Volume" onChange={(e) => r.setVolume(gainFromPercent(+e.target.value))} style={{ ["--v" as string]: `${v}%` }} />
    </label>
  );
}
