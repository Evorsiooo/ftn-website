"use client";
// Site > Trash: deleted songs and replays wait here (restorable) until the retention period ends, then they are
// removed for good with their files (the cron does it, a few at a time).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, Radio, Trash2 } from "lucide-react";
import { AdminAuthGuard } from "@/components/admin/admin-auth-guard";
import { Body, Line, Loading, PageBar, Pill, Screen, Seg, formatWhen } from "@/components/admin/ui";
import { Cover } from "@/components/admin/radio-library/songs";
import { api } from "@/components/admin/radio-library/types";
import { confirmDialog, toast } from "@/components/gs/dialogs";
import { canManageRadio } from "@/lib/rbac";

interface TrashData {
  retentionDays: number;
  songBytes: number;
  songs: { id: string; title: string; artist: string; thumbnail: string | null; deletedAt: number }[];
  replays: { id: string; title: string; startedAt: number; deletedAt: number }[];
}
type Item = { type: "song" | "replay"; id: string; title: string; sub: string; thumb: string | null; at: number };
type Show = "all" | "song" | "replay";

const DAY = 24 * 3600_000;
const DAYS = [7, 14, 30, 60, 90, 180, 365];
const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

export default function TrashPage() {
  const [data, setData] = useState<TrashData | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<Show>("all");

  const load = useCallback(() => {
    api<TrashData>("/api/admin/radio/trash").then(setData).catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

  const items: Item[] = useMemo(
    () =>
      data
        ? [
            ...data.songs.map((s) => ({ type: "song" as const, id: s.id, title: s.title, sub: s.artist, thumb: s.thumbnail, at: s.deletedAt })),
            ...data.replays.map((r) => ({ type: "replay" as const, id: r.id, title: r.title, sub: `Recorded ${formatWhen(r.startedAt)}`, thumb: null, at: r.deletedAt })),
          ].sort((a, b) => b.at - a.at)
        : [],
    [data]
  );
  const shown = items.filter((i) => show === "all" || i.type === show);

  const post = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await api("/api/admin/radio/trash", { method: "POST", body: JSON.stringify(body) });
      toast(done);
      load();
    } catch (err: any) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };
  const forever = async (it: Item) => {
    if (!(await confirmDialog(`Delete “${it.title}” for good? ${it.type === "song" ? "Its file is removed and it leaves every playlist." : "Its recording is removed."} This can't be undone.`, { ok: "Delete forever", danger: true }))) return;
    await post({ action: "purge", type: it.type, id: it.id }, `“${it.title}” was deleted for good.`);
  };
  const empty = async () => {
    if (!(await confirmDialog(`Delete everything in the Trash for good (${items.length} item${items.length === 1 ? "" : "s"})? Files are removed and this can't be undone.`, { ok: "Empty the Trash", danger: true }))) return;
    await post({ action: "empty" }, "The Trash is empty.");
  };

  const counts = { all: items.length, song: data?.songs.length ?? 0, replay: data?.replays.length ?? 0 };
  const filter = (
    <Seg
      value={show}
      onChange={setShow}
      label="Show"
      options={[
        { value: "all" as const, label: "All", n: counts.all },
        { value: "song" as const, label: "Songs", n: counts.song },
        { value: "replay" as const, label: "Replays", n: counts.replay },
      ]}
    />
  );
  const days = data ? (DAYS.includes(data.retentionDays) ? DAYS : [...DAYS, data.retentionDays].sort((a, b) => a - b)) : DAYS;
  const left = (t: number) => (data ? Math.max(0, Math.ceil((t + data.retentionDays * DAY - Date.now()) / DAY)) : 0);

  return (
    <AdminAuthGuard requiredPermission={canManageRadio} featureTitle="Trash">
      <Screen>
        <PageBar
          title="Trash"
          tools={filter}
          mrow={filter}
          end={
            <button type="button" className="btn sm" disabled={busy || !items.length} onClick={empty}>
              <Trash2 className="ic-sm" /> Empty the Trash
            </button>
          }
        />
        <Body scroll>
          <div className="formcol wide" style={{ display: "grid", gap: 16, alignContent: "start" }}>
            {error ? (
              <div className="empty">Could not load the Trash.</div>
            ) : !data ? (
              <Loading />
            ) : (
              <>
                <Line label="Keep deleted items for" help={`Then they are removed for good, files included. Until then they use storage: ${mb(data.songBytes)} for the songs, plus the replay recordings.`}>
                  <select
                    className="select sm"
                    style={{ width: 150, flex: "none" }}
                    value={data.retentionDays}
                    disabled={busy}
                    aria-label="Days to keep deleted items"
                    onChange={(e) => post({ retentionDays: Number(e.target.value) }, `The Trash now keeps items for ${e.target.value} days.`)}
                  >
                    {days.map((d) => (
                      <option key={d} value={d}>
                        {d} days
                      </option>
                    ))}
                  </select>
                </Line>
                {shown.length === 0 ? (
                  <div className="rows">
                    <div className="r muted">{items.length ? "Nothing of that kind in the Trash." : "The Trash is empty. Deleted songs and replays show up here."}</div>
                  </div>
                ) : (
                  <div className="rows">
                    {shown.map((it) => (
                      <div key={`${it.type}-${it.id}`} className="r">
                        {it.type === "song" ? (
                          <Cover src={it.thumb} size={40} />
                        ) : (
                          <span className="thumb faint" style={{ width: 40, height: 40, flex: "none", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                            <Radio className="ic-sm" aria-hidden />
                          </span>
                        )}
                        <div className="grow">
                          <div className="trunc" style={{ fontWeight: 600 }}>
                            {it.title}
                          </div>
                          <div className="t12 muted trunc">
                            {it.sub} · deleted {formatWhen(it.at)}
                          </div>
                        </div>
                        <span className="hide-m">
                          <Pill tone={it.type === "song" ? "grey" : "blue"}>{it.type === "song" ? "Song" : "Replay"}</Pill>
                        </span>
                        <span className="muted t12" style={{ flex: "none", textAlign: "right", whiteSpace: "nowrap" }}>
                          <span className="hide-m" style={{ display: "inline-block", width: 88 }}>
                            {left(it.at)} {left(it.at) === 1 ? "day" : "days"} left
                          </span>
                          <span className="show-m">{left(it.at)}d</span>
                        </span>
                        <button type="button" className="btn sm" disabled={busy} aria-label={`Restore ${it.title}`} onClick={() => post({ action: "restore", type: it.type, id: it.id }, `“${it.title}” is back.`)}>
                          <RotateCcw className="ic-sm" /> <span className="hide-m">Restore</span>
                        </button>
                        <button type="button" className="iconbtn" disabled={busy} aria-label={`Delete ${it.title} for good`} onClick={() => forever(it)}>
                          <Trash2 className="ic-sm" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </Body>
      </Screen>
    </AdminAuthGuard>
  );
}
