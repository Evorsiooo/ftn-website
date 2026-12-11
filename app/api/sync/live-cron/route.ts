import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { syncConfiguredTwitchLives } from "@/lib/twitch";
import { syncAllConfiguredChannels } from "@/lib/youtube";
import { syncRadioLive } from "@/lib/radio/live";
import { syncOpenImports } from "@/lib/radio/library";
import { runAlbumAudioCheck } from "@/lib/radio/album-audio";
import { refreshAnalysisIndex } from "@/lib/radio/analysis-index";
import { radioBucket } from "@/lib/radio/store";
import { publishProgram } from "@/lib/radio/program";
import { purgeExpired } from "@/lib/radio/trash";
import { tidy } from "@/lib/radio/studio";
import { logEvent } from "@/lib/logs";

export const runtime = "edge";

// Called every minute by the Cloudflare cron Worker (workers/post-scheduler), so live streams and
// new videos show up without anyone having to load a page first. Twitch and radio library imports
// are checked on every call; YouTube only when ?youtube=1 is passed (the Worker does this every
// 5 minutes) and, as always, no more often than the sync's own cooldown. It also notes whether an
// OBS show is live on Icecast.
export async function POST(request: NextRequest) {
  const accepted = [process.env.SCHEDULE_CRON_SECRET, process.env.RADIO_CRON_SECRET].filter(Boolean);
  const provided = request.headers.get("x-cron-secret");
  if (!provided || !accepted.includes(provided)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const d1 = (process.env as any).DB as D1Database;
  if (!d1) return NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  const db = getDb(d1);

  const out: Record<string, unknown> = {};
  try {
    out.twitch = await syncConfiguredTwitchLives(db);
  } catch (err: any) {
    out.twitchError = err?.message || "Twitch sync failed";
  }
  try {
    // a live OBS show on Icecast: players switch to it (lib/radio/live.ts)
    out.radioLive = await syncRadioLive(db);
  } catch (err: any) {
    out.radioLiveError = err?.message || "Icecast check failed";
  }
  try {
    // the Studio (people who left, a show nobody runs), then radio/program.json (airings roll
    // forward). Automated (playlist) shows get no replay (Adrien, 2026-11-26: they filled the tab).
    await tidy(db);
    await publishProgram(db);
  } catch (err: any) {
    out.radioProgramError = err?.message || "Radio program failed";
  }
  if (request.nextUrl.searchParams.get("youtube") === "1") {
    try {
      const yt = await syncAllConfiguredChannels(db, { cooldownMs: 4 * 60 * 1000 });
      out.youtube = { synced: yt.synced, message: yt.message };
    } catch (err: any) {
      out.youtubeError = err?.message || "YouTube sync failed";
    }
  }
  // Radio library imports that nobody is watching on the Library page: one cheap query when
  // there are none, otherwise one downloader request per unfinished import.
  try {
    const imports = await syncOpenImports(db);
    if (imports.checked) out.radioImports = imports;
  } catch (err: any) {
    out.radioImportsError = err?.message || "Radio import sync failed";
  }
  // The album-audio check of the library's songs (BitChord's resolveAudio, on the downloader):
  // one batch at a time; one cheap query once every song is checked.
  try {
    const albumAudio = await runAlbumAudioCheck(db);
    if (albumAudio) out.albumAudio = albumAudio;
  } catch (err: any) {
    out.albumAudioError = err?.message || "Album audio check failed";
  }
  // The AutoDJ's next-song picker reads key, tempo and energy from this index of the shared analyses.
  try {
    const bucket = radioBucket();
    if (bucket) {
      const d1 = (process.env as any).DB as D1Database | undefined;
      const idx = await refreshAnalysisIndex(bucket, d1 ? getDb(d1) : undefined);
      if (idx.added || idx.removed || idx.waiting) out.radioAnalysisIndex = idx;
    }
  } catch (err: any) {
    out.radioAnalysisIndexError = err?.message || "Analysis index failed";
  }
  // The Trash: songs and replays past the retention period are removed for real, a few per run, every 5 minutes.
  if (new Date().getUTCMinutes() % 5 === 0) {
    try {
      const purged = await purgeExpired(db);
      if (purged.songs || purged.replays) out.radioTrash = purged;
    } catch (err: any) {
      out.radioTrashError = err?.message || "Trash purge failed";
    }
  }
  // failures of the every-minute jobs go in Admin > Logs (the same failure repeats as one line with a count)
  for (const [key, value] of Object.entries(out)) {
    if (key.endsWith("Error") && typeof value === "string") await logEvent(db, { area: "sync", message: `${key.slice(0, -5)}: ${value}` });
  }
  return NextResponse.json(out);
}
