import { logEvent } from "@/lib/logs";
import { and, eq, gt, gte, inArray, lt, lte, or, sql } from "drizzle-orm";
import type { DbClient } from "@/db";
import { radioCollectionSongs, radioImports, radioPlaylists, radioPlaylistSongs, radioSongs, radioVersions } from "@/db/schema";
import { getSecureRadioSettings } from "@/lib/radio";
import { guessTitleArtist } from "@/lib/radio/metadata";

/**
 * The radio's song library. Songs come from the VPS downloader (euno-radio, spec
 * plans/radio/download-api.md), which only downloads into the ftn-radio R2 bucket; the website
 * records what it reports. The downloader lives on the same host as the password rotation
 * endpoint and takes the same token, so no new setting is needed.
 */

export function radioBucket(): R2Bucket | null {
  return (process.env as unknown as { ftn_radio?: R2Bucket }).ftn_radio ?? null;
}

// ---------- downloader API ----------

export interface DownloaderSong {
  source: "youtube" | "soundcloud";
  sourceId: string;
  sourceUrl: string;
  title: string;
  artist: string;
  album?: string | null;
  releaseYear?: number | null;
  durationSec: number;
  thumbnail?: string | null;
  loudnessDb?: number | null;
  audio: { r2Key: string; bytes?: number; contentType?: string };
  metaKey?: string;
  // How sure title and artist are, and the raw fields behind them (download-api.md; absent on older songs).
  metadataSource?: "tagged" | "topic-channel" | "spotify" | "video" | "ytmusic" | null;
  track?: string | null;
  artists?: string[] | null;
  rawTitle?: string | null;
  channel?: string | null;
  /** BitChord's music-video flag (wide picture); absent on songs stored before the album-audio check. */
  musicVideo?: boolean;
  /** What BitChord's resolveAudio decided for the link (YouTube; absent on older songs). */
  resolve?: AudioResolve | null;
  /** The YouTube Music catalogue row the audio is, when it is one. */
  catalog?: { videoId: string; title: string; artist: string; album: string | null; thumbnail: string | null } | null;
}

/**
 * YouTube Music's square cover for a catalogue song, at 544 px (BitChord's artworkAtPixels:
 * googleusercontent resizes on demand). Null when the song has none.
 */
export function catalogCover(song: Pick<DownloaderSong, "catalog">): string | null {
  const url = song.catalog?.thumbnail;
  if (!url || !url.startsWith("https://")) return null;
  return /googleusercontent\.com|ggpht\.com/.test(url) ? `${url.replace(/=[^/=]*$/, "")}=w544-h544-l90-rj` : url;
}

export type ResolveOutcome = "song" | "official-pair" | "search" | "search-drift" | "no-match" | "lookup-failed";

export interface AudioResolve {
  requestedId: string;
  requestedTitle: string | null;
  requestedArtist: string | null;
  requestedIsVideo: boolean | null;
  outcome: ResolveOutcome;
  query: string | null;
  /** "library-names": found by the second attempt, with our library's names (not BitChord's). */
  via?: string | null;
  /** The names that second attempt searched with, and whether it searched anything. */
  names?: { title: string; artist: string | null } | null;
  namesTried?: boolean;
  error: string | null;
  audioId: string;
  checkedAt: string;
}

/** The audio_check_names value for a song's library title and artist. */
export const audioCheckNamesOf = (title: string, artist: string | null | undefined) => `${title}\n${artist ?? ""}`;

/** The library's audio_check value for a resolveAudio outcome (null: ask again later). */
export function audioCheckOf(resolve: AudioResolve | null | undefined): "album" | "swapped" | "unmatched" | null {
  if (!resolve) return null;
  if (resolve.outcome === "song") return "album";
  if (resolve.outcome === "no-match") return "unmatched";
  if (resolve.outcome === "lookup-failed") return null;
  return resolve.requestedId === resolve.audioId ? "album" : "swapped";
}

/** One line on how a song's audio was found, for the song pane. */
export function audioCheckNote(resolve: AudioResolve | null | undefined): string | null {
  if (!resolve) return null;
  const from = resolve.requestedTitle ? `“${resolve.requestedTitle}”${resolve.requestedArtist ? ` by ${resolve.requestedArtist}` : ""}` : resolve.requestedId;
  switch (resolve.outcome) {
    case "official-pair":
      return `Album version of ${from} (YouTube Music's own pairing)`;
    case "search":
    case "search-drift":
      return `Album version of ${from} (found searching “${resolve.query ?? ""}”${resolve.via === "library-names" ? ", with the library's names" : ""})`;
    case "no-match":
      return `No album version of ${from} on YouTube Music`;
    default:
      return null;
  }
}

export interface Candidate {
  videoId?: string;
  url: string;
  title: string;
  artists?: string[];
  album?: string | null;
  durationSec?: number;
  kind?: string;
  score?: number;
}

export interface SpotifyTrack {
  spotifyId: string;
  title: string;
  artists: string[];
  durationMs?: number;
  explicit?: boolean;
}

export interface JobItem {
  index: number;
  state: string;
  url?: string;
  title?: string;
  spotify?: SpotifyTrack;
  candidates?: Candidate[];
  song?: DownloaderSong;
  error?: string | null;
}

export interface Job {
  id: string;
  state: "queued" | "expanding" | "running" | "done" | "failed" | "cancelled";
  url: string;
  source: string;
  meta: unknown;
  title: string | null;
  total: number;
  sourceTotal?: number;
  counts: Record<string, number>;
  error: string | null;
  items?: JobItem[];
}

/** One Spotify track waiting for someone to pick a match (or skip it). */
export interface ReviewItem {
  index: number;
  spotify: SpotifyTrack | null;
  candidates: Candidate[];
}

export interface ReviewState {
  open: ReviewItem[];
  answered: number[];
  /** Spotify ids picked or skipped, so a re-sync of the playlist doesn't ask about them again. */
  answeredIds?: string[];
  /** What the source says it has, when more than the downloader could list (Spotify: first 100). */
  sourceTotal?: number;
}

export function parseReview(raw: string | null): ReviewState {
  if (!raw) return { open: [], answered: [] };
  try {
    const v = JSON.parse(raw);
    return {
      open: Array.isArray(v?.open) ? v.open : [],
      answered: Array.isArray(v?.answered) ? v.answered : [],
      answeredIds: Array.isArray(v?.answeredIds) ? v.answeredIds : [],
      ...(typeof v?.sourceTotal === "number" ? { sourceTotal: v.sourceTotal } : {}),
    };
  } catch {
    return { open: [], answered: [] };
  }
}

export const FINAL_STATES = ["done", "failed", "cancelled"];

/**
 * radio_imports.state is not one of FINAL_STATES. Same rows as notInArray(state, FINAL_STATES), but written as
 * ranges around the three final values so the database can use radio_imports_state_idx: NOT IN read every
 * import ever made, every minute, to find the (usually zero) open ones.
 */
export function openImportState() {
  const s = radioImports.state;
  return or(lt(s, "cancelled"), and(gt(s, "cancelled"), lt(s, "done")), and(gt(s, "done"), lt(s, "failed")), gt(s, "failed"))!;
}

export class DownloaderError extends Error {
  constructor(message: string, readonly status = 502, readonly upstream = 0) {
    super(message);
  }
}

async function downloaderTarget(db: DbClient): Promise<{ base: string; token: string }> {
  const secure = await getSecureRadioSettings(db);
  if (!secure.rotationEndpointUrl || !secure.rotationEndpointToken) {
    throw new DownloaderError("The song downloader isn't set up: add the password rotation endpoint and token in Settings, Connections.", 503);
  }
  let base: string;
  try {
    base = new URL(secure.rotationEndpointUrl).origin;
  } catch {
    throw new DownloaderError("The password rotation endpoint in Settings, Connections isn't a valid URL.", 503);
  }
  return { base, token: secure.rotationEndpointToken };
}

async function downloader<T>(db: DbClient, path: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<T> {
  const { base, token } = await downloaderTarget(db);
  let res: Response;
  try {
    res = await fetch(base + path, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err: any) {
    throw new DownloaderError(`Could not reach the song downloader: ${err?.message || "request failed"}`);
  }
  const body = (await res.json().catch(() => null)) as any;
  if (!res.ok) {
    if (res.status === 404 && !body) throw new DownloaderError("The song downloader refused the request (wrong token, or the VPS isn't updated).");
    throw new DownloaderError(body?.error || `The song downloader answered ${res.status}`, res.status === 400 ? 400 : 502, res.status);
  }
  return body as T;
}

export const startJob = (db: DbClient, url: string, meta: unknown) =>
  downloader<{ jobId: string; job: Job }>(db, "/api/download", { method: "POST", body: JSON.stringify({ url, meta }) });

/** The album-audio check of songs already in the library (lib/radio/album-audio.ts). */
export const startRecheck = (db: DbClient, songs: { videoId: string; songId: string; title: string; artist: string }[]) =>
  downloader<{ jobId: string; job: Job }>(db, "/api/download", { method: "POST", body: JSON.stringify({ recheck: songs, meta: { kind: "album-audio-check" } }) });

export const getJob = (db: DbClient, jobId: string) => downloader<{ job: Job }>(db, `/api/download/${encodeURIComponent(jobId)}`);

export const cancelJob = (db: DbClient, jobId: string) =>
  downloader<{ job: Job }>(db, `/api/download/${encodeURIComponent(jobId)}`, { method: "DELETE" });

/** A YouTube Music Songs search result (the VPS's GET /api/search). Adding one = importing its url. */
export type MusicSearchResult = {
  videoId: string;
  title: string;
  artist: string;
  album: string | null;
  durationSec: number | null;
  thumbnail: string | null;
  explicit: boolean;
  url: string;
};

/** Live search: the VPS asks YouTube Music (browsers can't, and it answers Cloudflare with nothing). */
export const searchMusic = (db: DbClient, q: string) =>
  downloader<{ songs: MusicSearchResult[] }>(db, `/api/search?q=${encodeURIComponent(q)}`, {}, 10_000);

// ---------- links ----------

/** Playlists, albums and sets: these become a library playlist linked to their source. */
export function linkKind(raw: string): { source: "youtube" | "soundcloud" | "spotify"; collection: boolean; mix?: boolean } | null {
  let url: URL;
  const value = raw.trim();
  if (/^spotify:(track|album|playlist):/i.test(value)) return { source: "spotify", collection: !/^spotify:track:/i.test(value) };
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  if (host === "youtube.com" || host === "youtu.be") {
    const collection = url.pathname === "/playlist" || url.pathname.startsWith("/browse/");
    // YouTube's "Mix" / radio lists (list=RD…) are generated without end: they never finish reading.
    if (collection && /^RD/.test(url.searchParams.get("list") || "")) return { source: "youtube", collection, mix: true };
    return { source: "youtube", collection };
  }
  if (host === "soundcloud.com" || host === "on.soundcloud.com") return { source: "soundcloud", collection: url.pathname.includes("/sets/") };
  if (host === "open.spotify.com") return { source: "spotify", collection: /\/(album|playlist)\//.test(url.pathname) };
  return null;
}

// ---------- already in the library? ----------

/** The video id of a single YouTube / YouTube Music link, or null. */
export function youtubeId(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.replace(/^(www|m|music)\./, "");
    const id = host === "youtu.be" ? url.pathname.split("/")[1] : host === "youtube.com" ? (url.pathname.startsWith("/shorts/") ? url.pathname.split("/")[2] : url.searchParams.get("v")) : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** What a search result says about the song, to recognise another upload of one the library has. */
export type SongHint = { title: string; artist: string; durationSec: number };

export function songHint(v: unknown): SongHint | null {
  const h = v as Partial<SongHint> | null;
  return h && typeof h.title === "string" && typeof h.artist === "string" && typeof h.durationSec === "number" && h.durationSec > 0
    ? { title: h.title.slice(0, 300), artist: h.artist.slice(0, 300), durationSec: h.durationSec }
    : null;
}

const foundColumns = { id: radioSongs.id, r2Key: radioSongs.r2Key, title: radioSongs.title, artist: radioSongs.artist, archived: radioSongs.archived, deletedAt: radioSongs.deletedAt };

/**
 * The library song a link would download again: the same YouTube video (its file name is the video id), or,
 * given [hint], the same artist and title within 5 s. Index lookups only; checked when adding, not while typing.
 */
export async function findInLibrary(db: DbClient, url: string, hint: SongHint | null = null) {
  const id = youtubeId(url);
  if (id) {
    const [same] = await db
      .select(foundColumns)
      .from(radioSongs)
      .where(and(gte(radioSongs.r2Key, `songs/youtube/${id}.`), lt(radioSongs.r2Key, `songs/youtube/${id}/`)))
      .limit(1);
    if (same) return same;
  }
  if (!hint) return null;
  const match = findDuplicate(hint, await duplicateCandidates(db, hint));
  if (!match) return null;
  const [row] = await db.select(foundColumns).from(radioSongs).where(eq(radioSongs.id, match.id));
  return row ?? null;
}

/** Why a song the library already has can't simply be added, or null when it can. */
export const unavailableReason = (song: { title: string; archived: boolean; deletedAt: Date | null }) =>
  song.deletedAt
    ? `"${song.title}" is already in the library, in the Trash. Restore it from Site, Trash.`
    : song.archived
      ? `"${song.title}" is already in the library, archived. Unarchive it on the Song library page.`
      : null;

/**
 * The library file of a finished download. When the download turned out to be a copy of a library song,
 * recordSongs deleted the new file, so this is the song already there.
 */
export async function libraryKeyFor(db: DbClient, item: JobItem): Promise<string | null> {
  const key = item.song!.audio.r2Key;
  const [own] = await db.select({ r2Key: radioSongs.r2Key }).from(radioSongs).where(eq(radioSongs.r2Key, key));
  if (own) return own.r2Key;
  const row = songRow(item.song!, item.spotify?.spotifyId ?? null, null);
  const match = findDuplicate(row, await duplicateCandidates(db, row));
  if (!match) return null;
  const [found] = await db.select({ r2Key: radioSongs.r2Key }).from(radioSongs).where(eq(radioSongs.id, match.id));
  return found?.r2Key ?? null;
}

// ---------- recording a job's results ----------

const clampText = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function songRow(song: DownloaderSong, spotifyId: string | null, userId: string | null, autodj = true) {
  const now = new Date();
  // A plain video's "Artist - Title (Official Video)" by its uploader becomes Title by Artist; the library
  // page then looks the song up in the music catalog for the exact names, album and cover.
  const named = guessTitleArtist({ ...song, durationSec: num(song.durationSec) ?? 0 });
  return {
    id: crypto.randomUUID(),
    r2Key: song.audio.r2Key,
    metaKey: song.metaKey ?? null,
    source: song.source,
    sourceId: song.sourceId ?? null,
    sourceUrl: song.sourceUrl ?? null,
    title: clampText(named.title, 300) || clampText(song.title, 300) || "Untitled",
    artist: clampText(named.artist, 300) || clampText(song.artist, 300) || "Unknown artist",
    album: clampText(song.album, 300) || null,
    releaseYear: num(song.releaseYear),
    durationSec: num(song.durationSec) ?? 0,
    loudnessDb: num(song.loudnessDb),
    thumbnailUrl: catalogCover(song) ?? (typeof song.thumbnail === "string" && song.thumbnail.startsWith("https://") ? song.thumbnail : null),
    spotifyId,
    bytes: num(song.audio.bytes),
    contentType: clampText(song.audio.contentType, 100) || null,
    archived: false,
    autodj,
    musicVideo: song.musicVideo === true,
    metadataSource: song.metadataSource ?? null,
    audioCheck: audioCheckOf(song.resolve),
    audioCheckedAt: song.resolve && audioCheckOf(song.resolve) ? now : null,
    audioCheckNote: audioCheckNote(song.resolve),
    audioCheckNames: song.resolve?.names?.title ? audioCheckNamesOf(song.resolve.names.title, song.resolve.names.artist) : null,
    // Getting ready: a song named by YouTube Music's catalogue needs no title check (BitChord's names come first)
    metaCheckedAt: song.metadataSource === "ytmusic" ? now : null,
    addedBy: userId,
    createdAt: now,
    updatedAt: now,
  };
}

// ---------- duplicates ----------

const squash = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");

/** The main artist: "Kanye West, Lupe Fiasco" -> "kanyewest"; YouTube's "X - Topic" and "XVEVO" channels -> "x". */
function mainArtist(artist: string): string {
  const first = artist.split(/,|&|\s+x\s+|\s+and\s+|\bfeat\.?|\bft\.?|\bfeaturing\b/i)[0] || artist;
  return squash(first.replace(/\s*-\s*topic$/i, "")).replace(/(vevo|official|music)$/, "");
}

/** The song's own name: drops "(Official Music Video)", "[HD]", "feat. …" and a leading "Artist - ". */
function bareTitle(title: string, artist: string): string {
  let t = title
    .replace(/[([][^)\]]*(official|video|audio|lyric|feat|ft\.|with |visuali[sz]er|\bhd\b|\b4k\b|\bhq\b|\bmv\b|remaster)[^)\]]*[)\]]/gi, "")
    .replace(/\s(feat|ft|featuring)\.?\s.*$/i, "");
  const dash = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash && mainArtist(dash[1]) && (mainArtist(dash[1]) === mainArtist(artist) || squash(artist).startsWith(mainArtist(dash[1])))) t = dash[2];
  return squash(t);
}

export interface DuplicateCandidate {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  spotifyId?: string | null;
}

/** The library song [song] is a copy of: same Spotify track, or same artist and title within 5 s. */
export function findDuplicate<T extends DuplicateCandidate>(song: Omit<DuplicateCandidate, "id">, library: T[]): T | null {
  if (song.spotifyId) {
    const same = library.find((s) => s.spotifyId === song.spotifyId);
    if (same) return same;
  }
  const title = bareTitle(song.title, song.artist);
  const artist = mainArtist(song.artist);
  if (!title) return null;
  return (
    library.find((s) => {
      if (Math.abs(s.durationSec - song.durationSec) > 5) return false;
      if (bareTitle(s.title, s.artist) !== title) return false;
      const a = mainArtist(s.artist);
      return a === artist || (!!a && !!artist && (a.startsWith(artist) || artist.startsWith(a)));
    }) ?? null
  );
}

const duplicateColumns = {
  id: radioSongs.id,
  r2Key: radioSongs.r2Key,
  title: radioSongs.title,
  artist: radioSongs.artist,
  durationSec: radioSongs.durationSec,
  spotifyId: radioSongs.spotifyId,
};

/**
 * The library songs [song] could be a copy of (findDuplicate's candidates): the same Spotify track, and
 * every song within 5 seconds of its length. Both are index lookups (migration 0035), a few dozen rows,
 * where the whole song table used to be read for every new song.
 */
export async function duplicateCandidates(db: DbClient, song: { durationSec: number; spotifyId?: string | null }) {
  const [bySpotify, byLength] = await Promise.all([
    song.spotifyId ? db.select(duplicateColumns).from(radioSongs).where(eq(radioSongs.spotifyId, song.spotifyId)) : Promise.resolve([]),
    db
      .select(duplicateColumns)
      .from(radioSongs)
      .where(and(gte(radioSongs.durationSec, song.durationSec - 5), lte(radioSongs.durationSec, song.durationSec + 5))),
  ]);
  return [...bySpotify, ...byLength];
}

/**
 * The song ids for [items] (finished downloader items), adding the songs that aren't in the library yet. A
 * song that is already in the library under another file (another upload of the same track, or the Spotify
 * match of a song added from YouTube) isn't added again: its new file is deleted and the library song is
 * used instead. Called with the items finished since the last check only (radio_imports.recorded_items).
 */
async function recordSongs(db: DbClient, items: JobItem[], userId: string | null, autodj = true): Promise<Map<string, string>> {
  const songs = items.filter((i) => i.song?.audio?.r2Key?.startsWith("songs/"));
  const keys = [...new Set(songs.map((i) => i.song!.audio.r2Key))];
  const ids = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 90) {
    const rows = await db.select({ id: radioSongs.id, r2Key: radioSongs.r2Key }).from(radioSongs).where(inArray(radioSongs.r2Key, keys.slice(i, i + 90)));
    rows.forEach((r) => ids.set(r.r2Key, r.id));
  }
  const fresh = new Map<string, ReturnType<typeof songRow>>();
  for (const item of songs) {
    const key = item.song!.audio.r2Key;
    if (ids.has(key) || fresh.has(key)) continue;
    fresh.set(key, songRow(item.song!, item.spotify?.spotifyId ?? null, userId, autodj));
  }
  if (fresh.size) {
    // songs added by this same call count too: a playlist can hold the same track twice
    const added: (DuplicateCandidate & { r2Key: string })[] = [];
    const copies: string[] = [];
    for (const [key, row] of [...fresh]) {
      const same = findDuplicate(row, [...(await duplicateCandidates(db, row)), ...added]);
      if (same && same.r2Key === key) {
        // the same file, recorded meanwhile by another check of this import: nothing to delete
        ids.set(key, same.id);
        fresh.delete(key);
      } else if (same) {
        ids.set(key, same.id);
        fresh.delete(key);
        copies.push(key, ...(row.metaKey ? [row.metaKey] : []));
      } else {
        added.push(row);
      }
    }
    const bucket = radioBucket();
    if (bucket && copies.length) await bucket.delete(copies).catch(() => {});
  }
  const rows = [...fresh.values()];
  // 28 columns: D1 allows 100 bound parameters per statement, so 3 rows per insert.
  for (let i = 0; i < rows.length; i += 3) {
    await db.insert(radioSongs).values(rows.slice(i, i + 3)).onConflictDoNothing();
  }
  if (rows.length) {
    const back = await db.select({ id: radioSongs.id, r2Key: radioSongs.r2Key }).from(radioSongs).where(inArray(radioSongs.r2Key, rows.map((r) => r.r2Key)));
    back.forEach((r) => ids.set(r.r2Key, r.id));
  }
  return ids;
}

/**
 * Puts [entries] (song id, position) in [playlistId], moving songs already there to their new place. Only
 * the songs an import check just recorded come here, so they are written without first reading the playlist.
 */
async function placeInPlaylist(db: DbClient, playlistId: string, entries: { songId: string; position: number }[]) {
  for (const e of entries) {
    await db
      .insert(radioPlaylistSongs)
      .values({ playlistId, songId: e.songId, position: e.position })
      .onConflictDoUpdate({ target: [radioPlaylistSongs.playlistId, radioPlaylistSongs.songId], set: { position: e.position } });
  }
}

/** The downloader item numbers an import has recorded (radio_imports.recorded_items). */
export function parseRecorded(raw: string | null | undefined): Set<number> {
  if (!raw) return new Set();
  try {
    const v = JSON.parse(raw);
    return new Set(Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n)) : []);
  } catch {
    return new Set();
  }
}

type ImportRow = typeof radioImports.$inferSelect;

/** Writes a line in the site's error log (Admin > Logs). Never throws. */
export const logRadioError = (db: DbClient, area: string, message: string, detail?: string | null, importId?: string | null) =>
  logEvent(db, { area: area === "sync" ? "sync" : "import", message, detail, importId });

export interface ImportFailure {
  index: number;
  song: string;
  reason: string;
}

export function parseFailures(raw: string | null | undefined): ImportFailure[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** What a failed job item was: the Spotify track, or its title or link. */
const itemName = (i: JobItem) => (i.spotify ? `${i.spotify.artists?.join(", ") || "?"} - ${i.spotify.title}` : i.title || i.url || `item ${i.index + 1}`);

/**
 * Brings one import up to date with its downloader job: adds the songs it has finished, puts
 * them in its playlist, and keeps the counts and the review list. Writes only what changed.
 */
export async function syncImport(db: DbClient, row: ImportRow): Promise<ImportRow> {
  let job: Job;
  try {
    job = (await getJob(db, row.id)).job;
  } catch (err) {
    if (err instanceof DownloaderError && err.upstream === 404) {
      // the VPS keeps jobs 14 days; one it no longer has can't finish
      const patch = { state: "failed", error: "The downloader no longer has this job.", updatedAt: new Date() };
      await db.update(radioImports).set(patch).where(eq(radioImports.id, row.id));
      return { ...row, ...patch };
    }
    throw err;
  }
  const items = job.items ?? [];
  // only the songs finished since the last check: re-reading every finished song (and, for each new one,
  // the whole library) on every check is what a large import couldn't afford
  const recorded = parseRecorded(row.recordedItems);
  const done = items.filter((i) => i.state === "done" && i.song && !recorded.has(i.index));
  const ids = await recordSongs(db, done, row.createdBy, row.collectionOf ? row.autodj : true);
  if (row.collectionOf && ids.size) await addToCollection(db, row.collectionOf, [...new Set(ids.values())], row.autodj);

  if (row.playlistId) {
    const entries = done
      .map((i) => ({ songId: ids.get(i.song!.audio.r2Key), position: row.position ?? i.index }))
      .filter((e): e is { songId: string; position: number } => Boolean(e.songId));
    await placeInPlaylist(db, row.playlistId, entries);
  }

  // Review: items someone hasn't answered yet, plus new ones; answered ones are remembered so the
  // job (which keeps saying needs_review) doesn't bring them back.
  const reviewState = parseReview(row.review);
  const known = new Set([...reviewState.open.map((r) => r.index), ...reviewState.answered]);
  const fresh = items.filter((i) => i.state === "needs_review" && !known.has(i.index));
  // Tracks of this playlist already asked about in an earlier import (open or answered) aren't asked again.
  const askedBefore = new Set<string>();
  if (fresh.length && row.playlistId) {
    const others = await db.select({ id: radioImports.id, review: radioImports.review }).from(radioImports).where(eq(radioImports.playlistId, row.playlistId));
    for (const o of others) {
      if (o.id === row.id) continue;
      const r = parseReview(o.review);
      r.open.forEach((x) => x.spotify?.spotifyId && askedBefore.add(x.spotify.spotifyId));
      r.answeredIds?.forEach((x) => askedBefore.add(x));
    }
  }
  for (const i of fresh) {
    if (i.spotify?.spotifyId && askedBefore.has(i.spotify.spotifyId)) {
      reviewState.answered.push(i.index);
      continue;
    }
    {
      reviewState.open.push({ index: i.index, spotify: i.spotify ?? null, candidates: (i.candidates ?? []).slice(0, 3) });
    }
  }
  if (typeof job.sourceTotal === "number" && job.total && job.sourceTotal > job.total) reviewState.sourceTotal = job.sourceTotal;
  const review = reviewState.open.length || reviewState.answered.length || reviewState.sourceTotal ? JSON.stringify(reviewState) : null;

  for (const i of done) recorded.add(i.index);
  const recordedItems = recorded.size ? JSON.stringify([...recorded].sort((a, b) => a - b)) : null;
  // Why songs failed, kept from the downloader's job (which it deletes after 14 days); new ones go in the error log.
  const failedItems = items.filter((i) => i.state === "failed");
  const failures: ImportFailure[] = failedItems.map((i) => ({ index: i.index, song: itemName(i).slice(0, 200), reason: (i.error || "No reason given by the downloader").slice(0, 3000) }));
  const knownFailures = new Set(parseFailures(row.failures).map((f) => f.index));
  for (const f of failures) if (!knownFailures.has(f.index)) await logRadioError(db, "import", `${f.song}: ${f.reason}`, row.url, row.id);
  if (job.error && job.error !== row.error) await logRadioError(db, "import", job.error, row.url, row.id);
  const next = {
    failures: failures.length ? JSON.stringify(failures) : null,
    recordedItems,
    state: job.state,
    title: job.title ?? row.title,
    total: job.total ?? row.total,
    done: job.counts?.done ?? done.length,
    failed: job.counts?.failed ?? 0,
    review,
    error: job.error ?? null,
  };
  const changed = (Object.keys(next) as (keyof typeof next)[]).some((k) => next[k] !== row[k]);
  if (!changed) return row;
  const patch = { ...next, updatedAt: new Date() };
  await db.update(radioImports).set(patch).where(eq(radioImports.id, row.id));

  // A linked playlist takes its source's name as soon as the downloader knows it (until then it is
  // named after the link), and records when an import of it finished.
  if (row.playlistId && row.position == null) {
    const set: Partial<typeof radioPlaylists.$inferInsert> = {};
    if (job.title) {
      const [pl] = await db.select({ name: radioPlaylists.name, sourceUrl: radioPlaylists.sourceUrl }).from(radioPlaylists).where(eq(radioPlaylists.id, row.playlistId));
      if (pl && pl.name === pl.sourceUrl) set.name = job.title.slice(0, 200);
    }
    if (FINAL_STATES.includes(job.state)) set.lastSyncedAt = new Date();
    if (Object.keys(set).length) await db.update(radioPlaylists).set({ ...set, updatedAt: new Date() }).where(eq(radioPlaylists.id, row.playlistId));
  }
  return { ...row, ...patch };
}

/**
 * Puts [songIds] in [userId]'s collection. With [autodj], songs that were only in collections go on the
 * AutoDJ too; without it, songs already on the AutoDJ stay there.
 */
export async function addToCollection(db: DbClient, userId: string, songIds: string[], autodj: boolean): Promise<void> {
  const now = new Date();
  // 3 columns: up to 30 rows per statement
  for (let i = 0; i < songIds.length; i += 30) {
    const chunk = songIds.slice(i, i + 30);
    await db.insert(radioCollectionSongs).values(chunk.map((songId) => ({ userId, songId, createdAt: now }))).onConflictDoNothing();
    if (autodj) await db.update(radioSongs).set({ autodj: true, updatedAt: now }).where(and(inArray(radioSongs.id, chunk), eq(radioSongs.autodj, false)));
  }
}

/** Follows every unfinished import (the Library page while it's open, and the every-minute cron). */
export async function syncOpenImports(db: DbClient): Promise<{ checked: number; errors: string[] }> {
  const open = await db.select().from(radioImports).where(openImportState());
  const errors: string[] = [];
  for (const row of open) {
    try {
      await syncImport(db, row);
    } catch (err: any) {
      errors.push(`${row.id}: ${err?.message || "sync failed"}`);
      await logRadioError(db, "sync", err?.message || "sync failed", row.url, row.id);
    }
  }
  return { checked: open.length, errors };
}

// ---------- the songs the AutoDJ may play ----------

export interface LibrarySong {
  key: string;
  title: string;
  artist: string;
  album: string | null;
  durationSec: number;
  loudnessDb: number | null;
  thumbnail: string | null;
  /** BitChord's flag: a music video, which Automix's loop mixes skip. */
  musicVideo: boolean;
  /** On air: analysed for mixing and title-checked (migration 0036). The AutoDJ picks only these. */
  ready: boolean;
  /** False: only in broadcasters' collections, so the AutoDJ never picks it (a show can still play it). Left out when true. */
  autodj?: boolean;
}

const librarySongColumns = {
  key: radioSongs.r2Key,
  title: radioSongs.title,
  artist: radioSongs.artist,
  album: radioSongs.album,
  durationSec: radioSongs.durationSec,
  loudnessDb: radioSongs.loudnessDb,
  thumbnail: radioSongs.thumbnailUrl,
  musicVideo: radioSongs.musicVideo,
  ready: sql<number>`(${radioSongs.analysedAt} IS NOT NULL AND ${radioSongs.metaCheckedAt} IS NOT NULL)`.mapWith(Boolean),
  autodj: radioSongs.autodj,
};

// autodj is sent only when false: the list goes to every listener, and nearly every song is on the AutoDJ
const slim = ({ autodj, ...song }: LibrarySong): LibrarySong => (autodj === false ? { ...song, autodj } : song);

/** Every song that isn't archived, in the shape the radio engine reads. */
export async function playableSongs(db: DbClient): Promise<LibrarySong[]> {
  const rows = await db
    .select(librarySongColumns)
    .from(radioSongs)
    .where(eq(radioSongs.archived, false))
    .orderBy(radioSongs.createdAt);
  return rows.map(slim);
}

const PLAYABLE_SNAPSHOT_KEY = "radio/cache/playable-songs.json";

/** While songs are only added or edited (an import), the snapshot is rebuilt at most this often. */
const SNAPSHOT_ADDED_LAG_MS = 10 * 60_000;

/**
 * playableSongs as JSON text, from a snapshot in R2 while it is current. Two counters in radio_versions, moved
 * by database triggers, say whether it is: "songs" (any add, edit or delete) and "songs_removed" (a song
 * archived, deleted or given another file; migration 0035). A snapshot behind on "songs" only is kept for up
 * to 10 minutes: during an import a song arrives every few seconds and each rebuild reads the whole library,
 * while a song that can't play any more always rebuilds it at once. Returned as text so the 1+ MB list isn't
 * parsed and re-written by every request (the free plan's 10 ms CPU). Falls back to the database when R2 or the
 * counters can't be read.
 */
export async function playableSongsJson(db: DbClient): Promise<string> {
  const bucket = radioBucket();
  const versions = await db
    .select({ name: radioVersions.name, version: radioVersions.version })
    .from(radioVersions)
    .where(inArray(radioVersions.name, ["songs", "songs_removed"]))
    .catch(() => [] as { name: string; version: number }[]);
  const version = versions.find((v) => v.name === "songs")?.version;
  const removed = versions.find((v) => v.name === "songs_removed")?.version;
  if (!bucket || version === undefined) return JSON.stringify(await playableSongs(db));
  try {
    const snap = await bucket.get(PLAYABLE_SNAPSHOT_KEY);
    if (snap) {
      const meta = snap.customMetadata ?? {};
      const current = meta.version === String(version);
      const onlyAdded = removed !== undefined && meta.removed === String(removed) && Date.now() - snap.uploaded.getTime() < SNAPSHOT_ADDED_LAG_MS;
      if (current || onlyAdded) return await snap.text();
    }
  } catch {}
  const text = JSON.stringify(await playableSongs(db));
  const customMetadata: Record<string, string> = { version: String(version) };
  if (removed !== undefined) customMetadata.removed = String(removed);
  await bucket.put(PLAYABLE_SNAPSHOT_KEY, text, { httpMetadata: { contentType: "application/json" }, customMetadata }).catch(() => {});
  return text;
}

/** playableSongsJson, parsed (the Studio's skip and the AI's radio check). */
export async function cachedPlayableSongs(db: DbClient): Promise<LibrarySong[]> {
  return JSON.parse(await playableSongsJson(db)) as LibrarySong[];
}

/** The library songs for [keys] (for checking a running-order write), archived ones left out. */
export async function songsByKeys(db: DbClient, keys: string[]): Promise<Map<string, LibrarySong>> {
  const out = new Map<string, LibrarySong>();
  const unique = [...new Set(keys)];
  for (let i = 0; i < unique.length; i += 90) {
    const rows = await db
      .select({ ...librarySongColumns, archived: radioSongs.archived })
      .from(radioSongs)
      .where(inArray(radioSongs.r2Key, unique.slice(i, i + 90)));
    // archived is checked here, not in SQL: with it in the WHERE the database walked the archived index and
    // read the whole song table to find 1 to 4 songs. By key alone it uses the unique r2_key index.
    for (const { archived, ...song } of rows) if (!archived) out.set(song.key, slim(song));
  }
  return out;
}

/** Position after the last song of [playlistId]. */
export async function nextPosition(db: DbClient, playlistId: string): Promise<number> {
  const [r] = await db
    .select({ max: sql<number | null>`max(${radioPlaylistSongs.position})` })
    .from(radioPlaylistSongs)
    .where(eq(radioPlaylistSongs.playlistId, playlistId));
  return r?.max == null ? 0 : Number(r.max) + 1;
}

// ---------- shared by the admin routes ----------

/**
 * The radio engine's running orders in R2. A song lined up in one can't be deleted (listeners
 * would hit a missing file mid-song); archive it first and delete it once it has played.
 */
export const RUNNING_ORDER_KEYS = ["radio/autodj.json"];

export async function isLinedUp(bucket: R2Bucket, r2Key: string): Promise<boolean> {
  for (const key of RUNNING_ORDER_KEYS) {
    const obj = await bucket.get(key);
    if (!obj) continue;
    const timeline = (await obj.json().catch(() => null)) as { items?: { key?: string }[] } | null;
    if (timeline?.items?.some((i) => i.key === r2Key)) return true;
  }
  return false;
}
