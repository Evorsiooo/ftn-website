// Upcoming streams and premieres from the added YouTube channels, as livestream entries on the
// schedule. Runs at the end of the channel sync, on what that sync already fetched.
//
// - An entry's id is `yt_<video id>`. It lasts two hours until the stream really ends.
// - YouTube keeps the title and times up to date until staff change them. Everything else staff set
//   on the entry stays, and an entry they delete is not added again.
// - No entry is added when staff already have one for that video, or a stream without a video link
//   starting within 15 minutes.
import { and, eq, inArray } from "drizzle-orm";
import { DbClient } from "@/db";
import { broadcasts, siteSettings, youtubeSchedule } from "@/db/schema";
import { loadShowsAndBroadcasts } from "@/lib/schedule";
import { expandOccurrences } from "@/lib/schedule-core";

export interface YouTubeSeen {
  item: any; // a videos.list item with snippet, liveStreamingDetails and status
  channelId: string;
  channelTitle: string;
  channelHandle?: string;
  channelLogoUrl?: string;
}

/** What one sync run learnt from YouTube. */
export interface YouTubeRun {
  items: Map<string, YouTubeSeen>;
  asked: Map<string, string>; // video id -> channel id, for every successful videos.list request
  channelIds: Set<string>;
}

const MINUTE = 60_000;
const DEFAULT_LENGTH = 120 * MINUTE;
const LATE_LIMIT = 60 * MINUTE; // never went live this long after its start: taken off
const SAME_TIME = 15 * MINUTE;
const OWN_HANDLES = ["@ftntv"]; // tagged Live; other channels are Simulcast

export const scheduleIdFor = (youtubeId: string) => `yt_${youtubeId}`;

export async function trackedStreamIds(db: DbClient, channelId: string): Promise<string[]> {
  const rows = await db
    .select({ youtubeId: youtubeSchedule.youtubeId })
    .from(youtubeSchedule)
    .where(and(eq(youtubeSchedule.state, "active"), eq(youtubeSchedule.channelId, channelId)));
  return rows.map((r) => r.youtubeId);
}

const minute = (d: Date | null | undefined) => (d ? Math.floor(d.getTime() / MINUTE) : 0);
const seconds = (t: number) => new Date(Math.floor(t / 1000) * 1000);
const when = (iso: unknown) => {
  const t = typeof iso === "string" ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

async function readConfig(db: DbClient): Promise<{ channels: string[]; hidden: Set<string> }> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, "main_config")).limit(1);
  let config: any = {};
  try {
    config = JSON.parse(row?.valueJson || "{}");
  } catch {}
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : []);
  return { channels: strings(config.youtubeChannels), hidden: new Set(strings(config.hiddenVideoIds)) };
}

export async function syncUpcomingSchedule(
  db: DbClient,
  run: YouTubeRun,
  options: { targets: string[]; apiKey?: string; now?: Date }
) {
  const now = (options.now ?? new Date()).getTime();
  const config = await readConfig(db);
  const tracked = await db.select().from(youtubeSchedule).where(eq(youtubeSchedule.state, "active"));

  const upcoming = [...run.items].filter(([, s]) => s.item.snippet?.liveBroadcastContent === "upcoming");
  if (tracked.length === 0 && upcoming.length === 0) return;

  const { shows, broadcasts: list } = await loadShowsAndBroadcasts(db);
  const byId = new Map(list.map((b) => [b.id, b]));

  const remove = async (youtubeId: string, state: "stale" | null) => {
    await db.batch([
      db.delete(broadcasts).where(eq(broadcasts.id, scheduleIdFor(youtubeId))),
      state
        ? db.update(youtubeSchedule).set({ state }).where(eq(youtubeSchedule.youtubeId, youtubeId))
        : db.delete(youtubeSchedule).where(eq(youtubeSchedule.youtubeId, youtubeId)),
    ]);
  };
  const setState = (youtubeId: string, state: "done" | "dismissed") =>
    db.update(youtubeSchedule).set({ state }).where(eq(youtubeSchedule.youtubeId, youtubeId));

  // Channels removed from the site. Only when this run covered every configured channel and resolved
  // each one, so a failed lookup never empties the schedule.
  const complete =
    run.channelIds.size > 0 &&
    run.channelIds.size === options.targets.length &&
    config.channels.every((c) => options.targets.includes(c));

  // 1. Entries already on the schedule
  for (const t of tracked) {
    const entry = byId.get(scheduleIdFor(t.youtubeId));
    if (!entry) {
      await setState(t.youtubeId, "dismissed");
      continue;
    }
    if (entry.youtubeId !== t.youtubeId) continue; // staff pointed it at another video
    if (complete && !run.channelIds.has(t.channelId)) {
      if (t.startsAt.getTime() > now) await remove(t.youtubeId, null);
      else await setState(t.youtubeId, "done");
      continue;
    }
    if (!run.asked.has(t.youtubeId)) continue; // YouTube wasn't reached: change nothing
    const item = run.items.get(t.youtubeId)?.item;
    if (!item || (item.status?.privacyStatus && item.status.privacyStatus !== "public")) {
      await remove(t.youtubeId, null); // deleted or no longer public
      continue;
    }

    const details = item.liveStreamingDetails ?? {};
    const state = item.snippet?.liveBroadcastContent;
    const actualStart = when(details.actualStartTime);
    const actualEnd = when(details.actualEndTime);
    let start = t.startsAt.getTime();
    let end = t.endsAt.getTime();
    let done = false;

    if (state === "upcoming") {
      const scheduled = when(details.scheduledStartTime);
      if (scheduled !== null && minute(new Date(scheduled)) !== minute(t.startsAt)) {
        start = scheduled;
        end = scheduled + DEFAULT_LENGTH;
      }
      if (now > start + LATE_LIMIT) {
        await remove(t.youtubeId, "stale");
        continue;
      }
    } else if (state === "live") {
      // The start only ever moves earlier: moving it later would repeat a go-live Discord message.
      if (actualStart !== null && actualStart < start) start = actualStart;
      if (end < now + 5 * MINUTE) end = now + 30 * MINUTE;
    } else if (actualEnd !== null) {
      start = Math.min(start, actualStart ?? start);
      end = Math.max(actualEnd, start + MINUTE);
      done = true;
    } else {
      await remove(t.youtubeId, null); // the stream was cancelled
      continue;
    }

    const title = String(item.snippet?.title || t.title).trim().slice(0, 160);
    const next = { title, startsAt: seconds(start), endsAt: seconds(end) };
    const ownTitle = entry.title === t.title;
    const ownTimes = minute(entry.startsAt) === minute(t.startsAt) && minute(entry.endsAt) === minute(t.endsAt);
    const change: Partial<typeof next> = {};
    if (ownTitle && next.title !== t.title) change.title = next.title;
    if (ownTimes && (minute(next.startsAt) !== minute(t.startsAt) || minute(next.endsAt) !== minute(t.endsAt))) {
      change.startsAt = next.startsAt;
      change.endsAt = next.endsAt;
    }
    if (Object.keys(change).length > 0) {
      await db.batch([
        db.update(broadcasts).set({ ...change, updatedAt: new Date(now) }).where(eq(broadcasts.id, entry.id)),
        db.update(youtubeSchedule).set(change).where(eq(youtubeSchedule.youtubeId, t.youtubeId)),
      ]);
    }
    if (done) await setState(t.youtubeId, "done");
  }

  // 2. New ones
  const trackedIds = new Set(tracked.map((t) => t.youtubeId));
  const fresh = upcoming.filter(([id, s]) => !trackedIds.has(id) && !config.hidden.has(id) && s.item.status?.privacyStatus === "public");
  if (fresh.length === 0) return;

  const known = new Map<string, string>();
  for (let i = 0; i < fresh.length; i += 90) {
    const rows = await db
      .select({ youtubeId: youtubeSchedule.youtubeId, state: youtubeSchedule.state })
      .from(youtubeSchedule)
      .where(inArray(youtubeSchedule.youtubeId, fresh.slice(i, i + 90).map(([id]) => id)));
    rows.forEach((r) => known.set(r.youtubeId, r.state));
  }

  for (const [youtubeId, seen] of fresh) {
    const start = when(seen.item.liveStreamingDetails?.scheduledStartTime);
    if (start === null || now > start + LATE_LIMIT) continue;
    const state = known.get(youtubeId);
    if (state === "dismissed" || state === "done") continue;
    if (list.some((b) => b.youtubeId === youtubeId)) continue;
    const unlinked = list.filter((b) => b.onStream && !b.youtubeId);
    const clash = expandOccurrences(shows, unlinked, new Date(start - SAME_TIME), new Date(start + SAME_TIME), false).some(
      (o) => Math.abs(o.start.getTime() - start) <= SAME_TIME
    );
    if (clash) continue;

    const title = String(seen.item.snippet?.title || "").trim().slice(0, 160) || "YouTube stream";
    const startsAt = seconds(start);
    const endsAt = seconds(start + DEFAULT_LENGTH);
    const row = { youtubeId, channelId: seen.channelId, state: "active" as const, title, startsAt, endsAt };
    try {
      // Together or not at all: the fixed ids stop two runs at once adding it twice.
      await db.batch([
        state === "stale"
          ? db.update(youtubeSchedule).set(row).where(eq(youtubeSchedule.youtubeId, youtubeId))
          : db.insert(youtubeSchedule).values(row),
        db.insert(broadcasts).values({
          id: scheduleIdFor(youtubeId),
          title,
          presenter: seen.channelTitle.slice(0, 80),
          artUrl: seen.channelLogoUrl?.startsWith("https://") ? seen.channelLogoUrl : null,
          onRadio: false,
          onStream: true,
          kind: "once",
          tag: OWN_HANDLES.includes((seen.channelHandle || "").toLowerCase()) ? "live" : "simulcast",
          timezone: "UTC",
          startsAt,
          endsAt,
          youtubeId,
        }),
      ]);
    } catch (err) {
      console.warn("Could not add upcoming stream to the schedule:", youtubeId, err);
    }
  }
}
