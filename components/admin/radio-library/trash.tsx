"use client";
// The Trash tab: deleted songs and replays wait here (restorable) until the retention period ends, then they are
// removed for good with their files. Restore, delete forever, empty the Trash, and how many days it keeps items.
import React, { useCallback, useEffect, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { confirmDialog, toast } from "@/components/gs/dialogs";
import { api } from "@/components/admin/radio-library/types";
import { Cover } from "@/components/admin/radio-library/songs";

interface TrashData {
  retentionDays: number;
  songBytes: number;
  songs: { id: string; title: string; artist: string; thumbnail: string | null; bytes: number | null; deletedAt: number }[];
  replays: { id: string; title: string; startedAt: number; deletedAt: number }[];
}

const DAY = 24 * 3600_000;
const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`);
const fmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function TrashView({ onChanged }: { onChanged: () => void }) {
  const [data, setData] = useState<TrashData | null>(null);
  const [error, setError] = useState(false);
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<TrashData>("/api/admin/radio/trash")
      .then((d) => {
        setData(d);
        setDays(String(d.retentionDays));
      })
      .catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

  const post = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await api("/api/admin/radio/trash", { method: "POST", body: JSON.stringify(body) });
      toast(done);
      load();
      onChanged();
    } catch (err: any) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="empty">Could not load the Trash.</div>;
  if (!data) return <div className="empty">Loading…</div>;

  const left = (t: number) => Math.max(0, Math.ceil((t + data.retentionDays * DAY - Date.now()) / DAY));
  const items = [
    ...data.songs.map((s) => ({ type: "song" as const, id: s.id, title: s.title, sub: s.artist, thumb: s.thumbnail, at: s.deletedAt })),
    ...data.replays.map((r) => ({ type: "replay" as const, id: r.id, title: r.title, sub: `Replay from ${fmt.format(new Date(r.startedAt))}`, thumb: null, at: r.deletedAt })),
  ].sort((a, b) => b.at - a.at);

  const saveDays = async () => {
    const v = Number(days);
    if (!Number.isInteger(v) || v < 1 || v > 365 || v === data.retentionDays) return setDays(String(data.retentionDays));
    await post({ retentionDays: v }, `The Trash now keeps items for ${v} days.`);
  };
  const forever = async (it: (typeof items)[number]) => {
    if (!(await confirmDialog(`Delete “${it.title}” for good? ${it.type === "song" ? "Its file is removed and it leaves every playlist." : "Its recording is removed."} This can't be undone.`, { ok: "Delete forever", danger: true }))) return;
    await post({ action: "purge", type: it.type, id: it.id }, `“${it.title}” was deleted for good.`);
  };
  const empty = async () => {
    if (!(await confirmDialog(`Delete everything in the Trash for good (${items.length} item${items.length === 1 ? "" : "s"})? Files are removed and this can't be undone.`, { ok: "Empty the Trash", danger: true }))) return;
    await post({ action: "empty" }, "The Trash is empty.");
  };

  return (
    <div style={{ display: "grid", gap: 12, padding: "0 4px", minWidth: 0 }}>
      <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <span className="muted t12" style={{ flex: "1 1 260px" }}>
          Deleted songs and replays stay here, files included, and are removed for good after
        </span>
        <label className="row" style={{ gap: 6, alignItems: "center" }}>
          <input className="input" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} onBlur={saveDays} style={{ width: 72 }} aria-label="Days to keep trashed items" />
          <span className="t12">days</span>
        </label>
        <button type="button" className="btn sm danger" disabled={busy || !items.length} onClick={empty}>
          <Trash2 className="ic-sm" /> Empty the Trash
        </button>
      </div>
      <div className="muted t12">
        Trashed song files still use storage ({data.songBytes ? mb(data.songBytes) : "0 MB"} for songs; replay recordings are extra) until they are removed for good.
      </div>
      {!items.length ? (
        <div className="empty">The Trash is empty.</div>
      ) : (
        <table className="table phone-auto">
          <thead>
            <tr>
              <th style={{ width: 76 }} aria-label="Cover" />
              <th>Name</th>
              <th className="hide-m" style={{ width: 150 }}>Deleted</th>
              <th style={{ width: 90 }}>Left</th>
              <th style={{ width: 120 }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={`${it.type}-${it.id}`}>
                <td style={{ paddingTop: 2, paddingBottom: 2 }}>{it.type === "song" ? <Cover src={it.thumb} size={32} /> : <span className="pill grey">Replay</span>}</td>
                <td>
                  <div style={{ fontWeight: 600 }} className="trunc">{it.title}</div>
                  <div className="muted t12 trunc">{it.sub}</div>
                </td>
                <td className="hide-m muted">{fmt.format(new Date(it.at))}</td>
                <td className="muted">{left(it.at)} day{left(it.at) === 1 ? "" : "s"}</td>
                <td>
                  <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                    <button type="button" className="btn sm" disabled={busy} aria-label={`Restore ${it.title}`} onClick={() => post({ action: "restore", type: it.type, id: it.id }, `“${it.title}” is back.`)}>
                      <RotateCcw className="ic-sm" /> <span className="hide-m">Restore</span>
                    </button>
                    <button type="button" className="btn sm ghost" disabled={busy} onClick={() => forever(it)} aria-label="Delete forever">
                      <Trash2 className="ic-sm" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
