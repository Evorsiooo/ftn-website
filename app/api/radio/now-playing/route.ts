import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  prefetchRadioSettings,
  getPublicRadioSettings,
  getSecureRadioSettings,
  getStreamConfig,
  fetchTrackInfo,
  lookupAlbumArt,
  isRealTrack,
} from "@/lib/radio";
import { loadShowsAndBroadcasts, resolveCurrentAndNext } from "@/lib/schedule";

export const runtime = "edge";

// Every listener's player asks this every 10 s. Building the answer costs ~11 ms of CPU (settings, a
// decrypt, the schedule and a call to Icecast), above the free plan's 10 ms limit, so the answer is
// kept in Cloudflare's cache of the location for 4 seconds and shared by everyone asking there.
const CACHE_KEY = "https://ftn-now-playing.internal/v1";
const CACHE_SECONDS = 4;

// Public: what is on air right now. Never exposes secure radio settings.
export async function GET() {
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  if (cache) {
    const hit = await cache.match(CACHE_KEY).catch(() => undefined);
    if (hit) return new Response(hit.body, hit);
  }
  const res = await build();
  if (cache && res.ok && res.headers.get("x-ftn-np") === "full") {
    res.headers.delete("x-ftn-np");
    const stored = new Response(res.clone().body, res);
    stored.headers.set("Cache-Control", `public, max-age=${CACHE_SECONDS}`);
    await cache.put(CACHE_KEY, stored).catch(() => {});
  }
  res.headers.delete("x-ftn-np");
  return res;
}

async function build(): Promise<Response> {
  const empty = {
    online: false,
    stationName: "FTN Radio",
    discordBot: { link: "", command: "/setup" },
    track: null,
    listeners: null,
    artUrl: null,
    currentShow: null,
    nextShow: null,
  };
  try {
    const d1 = (process.env as any).DB as D1Database;
    if (!d1) return NextResponse.json(empty);
    const db = getDb(d1);

    // The schedule is optional here: if it can't be loaded the stream still reports
    // its own online state and track, just without show info.
    await prefetchRadioSettings(db);
    const [pub, secure, stream, data] = await Promise.all([
      getPublicRadioSettings(db),
      getSecureRadioSettings(db),
      getStreamConfig(db),
      loadShowsAndBroadcasts(db).catch((err) => {
        console.error("now-playing: schedule unavailable:", err);
        return { shows: [], broadcasts: [] };
      }),
    ]);

    if (!stream.webradioEnabled) return NextResponse.json({ ...empty, stationName: pub.stationName, discordBot: { link: pub.discordBotLink, command: pub.discordBotCommand } });

    const { current, next } = resolveCurrentAndNext(data.shows, data.broadcasts);
    const trackInfo = await fetchTrackInfo(secure, stream);
    // Only a real artist + title counts as a song. A blank, a placeholder, or a fixed label such as the
    // show or station name (what a live source like OBS often sends) is not shown as a song.
    // With song detection switched off in site settings the metadata is ignored entirely.
    const hasTrack =
      pub.songDetection &&
      trackInfo.online &&
      isRealTrack(trackInfo.artist, trackInfo.title, [current?.show?.name, pub.stationName, current?.show?.presenter]);

    // Show art wins while a show is scheduled; otherwise fall back to the track's cover art.
    let artUrl: string | null = current?.show?.artUrl || null;
    if (!artUrl && hasTrack) artUrl = await lookupAlbumArt(trackInfo.artist, trackInfo.title, secure);
    if (!artUrl) artUrl = pub.defaultArtUrl || null;

    const mapOcc = (o: typeof current) =>
      o && {
        name: o.title,
        presenter: o.presenter,
        description: o.description,
        artUrl: o.artUrl,
        tag: o.tag,
        start: o.start.toISOString(),
        end: o.end.toISOString(),
      };

    return NextResponse.json(
      {
        online: trackInfo.online,
        stationName: pub.stationName,
        discordBot: { link: pub.discordBotLink, command: pub.discordBotCommand },
        track: hasTrack ? { artist: trackInfo.artist, title: trackInfo.title } : null,
        listeners: trackInfo.listeners,
        artUrl,
        currentShow: mapOcc(current),
        nextShow: mapOcc(next),
      },
      { headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=10", "x-ftn-np": "full" } }
    );
  } catch (err) {
    console.error("now-playing error:", err);
    return NextResponse.json(empty);
  }
}
