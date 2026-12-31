"use client";
import { Select } from "@/components/ui/select";
import { DateTimeInput } from "@/components/ui/date-time-input";
import React, { useEffect, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { DT_CLASS } from "@/components/admin/ui";
import {
  BroadcastRecord,
  DAYS,
  ShowRecord,
  TAGS,
  defaultTimezone,
  timezoneList,
  toWallInput,
  wallInputToUtc,
} from "@/lib/schedule-client";
import { RO_STATES } from "@/lib/ro-states";
import { labelClass, selectClass } from "./styles";
import { uploadArt } from "./shows-tab";

export interface FormPreset {
  start?: Date;
  end?: Date;
}

interface Props {
  shows: ShowRecord[];
  broadcast?: BroadcastRecord; // edit mode when given
  preset?: FormPreset;
  onSaved: () => void;
  onCancel: () => void;
  onDelete?: () => void;
}

export function BroadcastForm({ shows, broadcast, preset, onSaved, onCancel, onDelete }: Props) {
  const editing = !!broadcast;
  const [timezone, setTimezone] = useState(broadcast?.timezone ?? defaultTimezone());
  const defaultStart = preset?.start ?? new Date(Math.ceil(Date.now() / 3600000) * 3600000 + 3600000);
  const defaultEnd = preset?.end ?? new Date(defaultStart.getTime() + 2 * 3600000);
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  const [onRadio, setOnRadio] = useState(broadcast ? broadcast.onRadio : true);
  const [onStream, setOnStream] = useState(broadcast ? broadcast.onStream : false);
  const [showId, setShowId] = useState(broadcast?.showId ?? "");
  const [title, setTitle] = useState(broadcast?.title ?? "");
  const [description, setDescription] = useState(broadcast?.description ?? "");
  // a one-time broadcast (no show): its own host and logo; it is never added to Shows & presenters
  const [presenter, setPresenter] = useState(broadcast?.presenter ?? "");
  const [artUrl, setArtUrl] = useState<string | null>(broadcast?.artUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const pickArt = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      setArtUrl(await uploadArt(file));
    } catch (err: any) {
      setError(err?.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };
  const [kind, setKind] = useState<"weekly" | "once">(broadcast?.kind ?? (preset ? "once" : "weekly"));
  const [tag, setTag] = useState(broadcast?.tag ?? "live");
  const [cancelled, setCancelled] = useState(broadcast?.status === "cancelled");
  const [youtube, setYoutube] = useState(broadcast?.youtubeId ?? "");
  const [day, setDay] = useState(broadcast?.dayOfWeek ?? defaultStart.getDay());
  const [time, setTime] = useState(broadcast?.startMinute != null ? hhmm(broadcast.startMinute) : toWallInput(defaultStart, timezone).slice(11));
  const [duration, setDuration] = useState(broadcast?.durationMinutes ?? 120);
  const [from, setFrom] = useState(toWallInput(broadcast?.startsAt ?? defaultStart, timezone));
  const [to, setTo] = useState(toWallInput(broadcast?.endsAt ?? defaultEnd, timezone));
  const [sportsEventId, setSportsEventId] = useState(broadcast?.sportsEventId ?? "");
  const [sportsEvents, setSportsEvents] = useState<{ id: string; label: string }[]>([]);
  const [notify, setNotify] = useState(broadcast?.notify ?? false);
  const [notifyMessage, setNotifyMessage] = useState(broadcast?.notifyMessage ?? "");
  const [notifyRoStates, setNotifyRoStates] = useState<string[]>(broadcast?.notifyRoStates ?? []);
  const [plays, setPlays] = useState<"hosted" | "playlist" | "stream">(broadcast?.plays ?? "hosted");
  const [playlistId, setPlaylistId] = useState(broadcast?.playlistId ?? "");
  const [streamUrl, setStreamUrl] = useState(broadcast?.streamUrl ?? "");
  const [playlists, setPlaylists] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    fetch("/api/admin/radio/playlists")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: any) => setPlaylists(Array.isArray(d?.playlists) ? d.playlists.map((p: any) => ({ id: p.id, name: p.name })) : []))
      .catch(() => {});
  }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Upcoming sports events this broadcast can cover; the sports pages show its badge on the event.
  useEffect(() => {
    fetch("/api/sports/data")
      .then((r) => r.json() as Promise<any>)
      .then((j) => {
        const leagues = new Map<string, string>((j.leagues ?? []).map((l: any) => [l.id, l.name]));
        const teams = new Map<string, string>((j.teams ?? []).map((t: any) => [t.id, t.name]));
        const list = (j.events ?? [])
          .filter((e: any) => e.status === "scheduled" || e.id === broadcast?.sportsEventId)
          .map((e: any) => ({
            id: e.id,
            label: `${leagues.get(e.leagueId) ?? "League"} · ${
              e.homeTeamId && e.awayTeamId ? `${teams.get(e.homeTeamId) ?? "?"} vs ${teams.get(e.awayTeamId) ?? "?"}` : `${e.round ? `Round ${e.round}: ` : ""}${e.name || "Race"}`
            } · ${new Date(e.startsAt).toLocaleDateString()}`,
          }));
        setSportsEvents(list);
      })
      .catch(() => {});
  }, [broadcast?.sportsEventId]);

  // Switching zone keeps a one-off at the same instant (its wall-clock fields are re-expressed);
  // weekly times keep their typed wall-clock values, which is what "set it in zone X" means.
  const changeTimezone = (next: string) => {
    if (kind === "once") {
      const s = wallInputToUtc(from, timezone);
      const en = wallInputToUtc(to, timezone);
      if (!isNaN(s.getTime()) && !isNaN(en.getTime())) {
        setFrom(toWallInput(s, next));
        setTo(toWallInput(en, next));
      }
    }
    setTimezone(next);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const body: Record<string, unknown> = {
      onRadio,
      onStream,
      showId: showId || null,
      title,
      description,
      presenter: showId ? null : presenter,
      artUrl: showId ? null : artUrl,
      kind,
      tag,
      timezone,
      status: cancelled ? "cancelled" : "scheduled",
      youtubeId: onStream ? youtube : null,
      sportsEventId: sportsEventId || null,
      notify,
      notifyMessage,
      notifyRoStates,
      plays: onRadio ? plays : "hosted",
      playlistId: onRadio && plays === "playlist" ? playlistId || null : null,
      streamUrl: onRadio && plays === "stream" ? streamUrl : null,
    };
    if (kind === "weekly") {
      Object.assign(body, { dayOfWeek: day, startTime: time, durationMinutes: duration });
    } else {
      const s = wallInputToUtc(from, timezone);
      const en = wallInputToUtc(to, timezone);
      if (isNaN(s.getTime()) || isNaN(en.getTime())) {
        setError("Valid start and end times are required.");
        return;
      }
      Object.assign(body, { startsAt: s.toISOString(), endsAt: en.toISOString() });
    }
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/admin/broadcasts/${broadcast!.id}` : "/api/admin/broadcasts", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        setError(data.error || "Failed to save");
        return;
      }
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  const check = "flex items-center gap-2 cursor-pointer";

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <span className={labelClass}>Airs on</span>
        <div className="flex gap-5">
          <label className={check}>
            <input type="checkbox" className="check" checked={onRadio} onChange={(e) => setOnRadio(e.target.checked)} /> Radio
          </label>
          <label className={check}>
            <input type="checkbox" className="check" checked={onStream} onChange={(e) => setOnStream(e.target.checked)} /> Livestream
          </label>
        </div>
      </div>

      <div>
        <label className={labelClass}>Show</label>
        <Select value={showId} onChange={(e) => setShowId(e.target.value)} className={selectClass}>
          <option value="">{onRadio ? "No show: fill in name, host and logo" : "No show"}</option>
          {shows.map((s) => (
            <option key={s.id} value={s.id}>
              {s.presenter ? `${s.name} — ${s.presenter}` : s.name}
            </option>
          ))}
        </Select>
        {!showId && onRadio && (
          <p className="help mt-1">For a one-time event. It airs like a show but isn&apos;t added to Shows &amp; presenters.</p>
        )}
      </div>

      {showId ? (
        <div>
          <label className={labelClass}>Title (optional, replaces the show name)</label>
          <input className="input w-full" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Grand Prix live" />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
          <div>
            <label className={labelClass}>Name</label>
            <input className="input w-full" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Election night special" required />
          </div>
          <div>
            <label className={labelClass}>Host (optional)</label>
            <input className="input w-full" value={presenter} onChange={(e) => setPresenter(e.target.value)} maxLength={80} placeholder="e.g. DJ Nova" />
          </div>
          <div>
            <label className={labelClass}>Logo (optional)</label>
            <div className="flex items-center gap-2">
              {artUrl ? <img src={artUrl} alt="" className="thumb" style={{ width: 32, height: 32 }} /> : <span className="thumb" style={{ width: 32, height: 32 }} />}
              <label className="btn sm">
                {uploading ? <Loader2 className="ic-sm spin" /> : <Upload className="ic-sm" />}
                {artUrl ? "Replace" : "Upload"}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => void pickArt(e.target.files?.[0])} />
              </label>
              {artUrl && (
                <button type="button" className="btn sm ghost" onClick={() => setArtUrl(null)}>
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {onRadio && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>What the radio plays</label>
            <Select value={plays} onChange={(e) => setPlays(e.target.value as any)} className={selectClass}>
              <option value="hosted">A hosted show (Studio or OBS)</option>
              <option value="playlist">A playlist from the library</option>
              <option value="stream">Another station&apos;s stream</option>
            </Select>
          </div>
          {plays === "playlist" && (
            <div>
              <label className={labelClass}>Playlist</label>
              <Select value={playlistId} onChange={(e) => setPlaylistId(e.target.value)} className={selectClass}>
                <option value="">Choose a playlist…</option>
                {playlists.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <p className="help mt-1">The AutoDJ shuffles its songs for the whole slot, mixing in as the slot starts.</p>
            </div>
          )}
          {plays === "stream" && (
            <div>
              <label className={labelClass}>Stream link</label>
              <input className="input w-full" value={streamUrl} onChange={(e) => setStreamUrl(e.target.value)} placeholder="https://…/stream.mp3" />
              <p className="help mt-1">Listeners switch to this stream for the slot. It must start with https://.</p>
            </div>
          )}
        </div>
      )}

      <div>
        <label className={labelClass}>Description (optional)</label>
        <input className="input w-full" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>

      {sportsEvents.length > 0 && (
        <div>
          <label className={labelClass}>Sports event (optional)</label>
          <Select value={sportsEventId} onChange={(e) => setSportsEventId(e.target.value)} className={selectClass}>
            <option value="">None</option>
            {sportsEvents.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </Select>
          <p className="help mt-1">Links this broadcast to the event so FTN+ Sports shows a Livestream or Radio badge on it.</p>
        </div>
      )}

      {onStream && (
        <div>
          <label className={labelClass}>YouTube link (optional)</label>
          <input className="input w-full"
            value={youtube}
            onChange={(e) => setYoutube(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=… or the video id"
          />
          <p className="help mt-1">
            Add it once the stream exists on YouTube so the schedule links to the FTN+ watch page.
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>Repeats</label>
          <Select value={kind} onChange={(e) => setKind(e.target.value as any)} className={selectClass}>
            <option value="once">One-off</option>
            <option value="weekly">Weekly</option>
          </Select>
        </div>
        <div>
          <label className={labelClass}>Type</label>
          <Select value={tag} onChange={(e) => setTag(e.target.value as any)} className={selectClass}>
            {TAGS.map((t) => (
              <option key={t} value={t}>
                {t[0].toUpperCase() + t.slice(1)}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {kind === "weekly" ? (
        <div className="grid grid-cols-2 gap-3 min-[420px]:grid-cols-3">
          <div>
            <label className={labelClass}>Day</label>
            <Select value={day} onChange={(e) => setDay(Number(e.target.value))} className={selectClass}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className={labelClass}>Start</label>
            <DateTimeInput type="time" value={time} onChange={(e) => setTime(e.target.value)} className={DT_CLASS} />
          </div>
          <div>
            <label className={labelClass}>Minutes</label>
            <input
              type="number"
              min={5}
              max={1440}
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className={selectClass}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Starts</label>
            <DateTimeInput type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className={DT_CLASS} />
          </div>
          <div>
            <label className={labelClass}>Ends</label>
            <DateTimeInput type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className={DT_CLASS} />
          </div>
        </div>
      )}
      <div>
        <label className={labelClass}>Timezone</label>
        <Select value={timezone} onChange={(e) => changeTimezone(e.target.value)} className={selectClass}>
          {timezoneList([timezone, defaultTimezone()]).map((z) => (
            <option key={z} value={z}>
              {z}
              {z === defaultTimezone() ? " (yours)" : ""}
            </option>
          ))}
        </Select>
        <p className="help mt-1">
          {kind === "weekly"
            ? "Weekly shows keep this local time all year: if the zone changes between summer and winter time, the show stays at the same wall-clock time."
            : "The start and end above are read in this zone."}
        </p>
      </div>

      <div className="space-y-2">
        <label className={check}>
          <input type="checkbox" className="check" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Notify users when it goes live
        </label>
        {notify && (
          <div className="space-y-3 pl-6">
            <div>
              <label className={labelClass}>Custom message (optional)</label>
              <input className="input w-full"
                value={notifyMessage}
                onChange={(e) => setNotifyMessage(e.target.value)}
                maxLength={500}
                placeholder="e.g. Tonight: the season finale!"
              />
            </div>
            <div>
              <span className={labelClass}>Ro-State feeds to notify</span>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {RO_STATES.map((s) => (
                  <label key={s.key} className={check}>
                    <input
                      type="checkbox"
                      checked={notifyRoStates.includes(s.key)}
                      onChange={(e) =>
                        setNotifyRoStates((cur) => (e.target.checked ? [...cur, s.key] : cur.filter((k) => k !== s.key)))
                      }
                    />{" "}
                    {s.label}
                  </label>
                ))}
              </div>
              <p className="help mt-1">
                When it starts, the message is posted in each ticked feed and published automatically. Once per airing.
              </p>
            </div>
          </div>
        )}
      </div>

      {editing && (
        <label className={check}>
          <input type="checkbox" className="check" checked={cancelled} onChange={(e) => setCancelled(e.target.checked)} /> Cancelled (stays on the
          schedule, marked as cancelled)
        </label>
      )}

      {error && <div className="err">{error}</div>}

      <div className="flex flex-wrap gap-2 border-t border-a-border pt-4">
        <button type="submit" disabled={saving || uploading} className="btn primary">
          {saving && <Loader2 className="ic spin" />}
          {editing ? "Save changes" : "Add to schedule"}
        </button>
        <button type="button" onClick={onCancel} className="btn ghost">
          Cancel
        </button>
        {editing && onDelete && (
          <button type="button" onClick={onDelete} className="btn ghost danger ml-auto">
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
