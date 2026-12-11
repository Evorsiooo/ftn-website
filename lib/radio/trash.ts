import { and, asc, eq, isNotNull, lt } from "drizzle-orm";
import type { DbClient } from "@/db";
import { radioReplayParts, radioReplays, radioSongs, siteSettings } from "@/db/schema";
import { isLinedUp, radioBucket } from "@/lib/radio/library";

/**
 * The Trash for songs and replays. Deleting moves the item here: a song is archived (so the AutoDJ, search, playlists
 * and the player skip it) and a replay is hidden, both with deleted_at set. Nothing else is touched, so a restore puts
 * everything back, playlists and collections included. The files stay in R2 until the item is purged.
 */
export const DEFAULT_RETENTION_DAYS = 30;
const KEY = "radio_trash";
const DAY = 24 * 3600_000;

export async function getRetentionDays(db: DbClient): Promise<number> {
  const [row] = await db.select({ v: siteSettings.valueJson }).from(siteSettings).where(eq(siteSettings.key, KEY));
  try {
    const days = Number(JSON.parse(row?.v ?? "{}").retentionDays);
    return Number.isInteger(days) && days >= 1 && days <= 365 ? days : DEFAULT_RETENTION_DAYS;
  } catch {
    return DEFAULT_RETENTION_DAYS;
  }
}

export async function setRetentionDays(db: DbClient, days: number): Promise<void> {
  const valueJson = JSON.stringify({ retentionDays: days });
  await db.insert(siteSettings).values({ key: KEY, valueJson, updatedAt: new Date() }).onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt: new Date() } });
}

export async function trashSong(db: DbClient, id: string): Promise<boolean> {
  const now = new Date();
  const rows = await db.update(radioSongs).set({ archived: true, deletedAt: now, updatedAt: now }).where(eq(radioSongs.id, id)).returning({ id: radioSongs.id });
  return rows.length > 0;
}

export async function trashReplay(db: DbClient, id: string): Promise<boolean> {
  const rows = await db.update(radioReplays).set({ hidden: true, deletedAt: new Date() }).where(eq(radioReplays.id, id)).returning({ id: radioReplays.id });
  return rows.length > 0;
}

export async function restoreSong(db: DbClient, id: string): Promise<boolean> {
  const rows = await db.update(radioSongs).set({ archived: false, deletedAt: null, updatedAt: new Date() }).where(and(eq(radioSongs.id, id), isNotNull(radioSongs.deletedAt))).returning({ id: radioSongs.id });
  return rows.length > 0;
}

export async function restoreReplay(db: DbClient, id: string): Promise<boolean> {
  const rows = await db.update(radioReplays).set({ hidden: false, deletedAt: null }).where(and(eq(radioReplays.id, id), isNotNull(radioReplays.deletedAt))).returning({ id: radioReplays.id });
  return rows.length > 0;
}

/** Removes a trashed song for real: its R2 files and its row (playlist entries go with it). "busy": still lined up on the radio. */
export async function purgeSong(db: DbClient, id: string): Promise<"purged" | "busy" | "missing"> {
  const bucket = radioBucket();
  if (!bucket) throw new Error("Radio storage unavailable");
  const [song] = await db.select().from(radioSongs).where(and(eq(radioSongs.id, id), isNotNull(radioSongs.deletedAt)));
  if (!song) return "missing";
  if (await isLinedUp(bucket, song.r2Key)) return "busy";
  await bucket.delete([song.r2Key, ...(song.metaKey ? [song.metaKey] : [])]);
  await db.delete(radioSongs).where(eq(radioSongs.id, id));
  return "purged";
}

/** Removes a trashed replay for real: its recordings in R2 and its parts. */
export async function purgeReplay(db: DbClient, id: string): Promise<"purged" | "missing"> {
  const bucket = radioBucket();
  if (!bucket) throw new Error("Radio storage unavailable");
  const [row] = await db.select({ id: radioReplays.id }).from(radioReplays).where(and(eq(radioReplays.id, id), isNotNull(radioReplays.deletedAt)));
  if (!row) return "missing";
  let cursor: string | undefined;
  do {
    const list = await bucket.list({ prefix: `replays/${id}/`, cursor });
    if (list.objects.length) await bucket.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  await db.delete(radioReplayParts).where(eq(radioReplayParts.replayId, id));
  await db.delete(radioReplays).where(eq(radioReplays.id, id));
  return "purged";
}

/** The cron's job: purge what has been in the Trash longer than the retention period, a few items per run (indexed on deleted_at). */
export async function purgeExpired(db: DbClient, limit = 5): Promise<{ songs: number; replays: number }> {
  const cutoff = new Date(Date.now() - (await getRetentionDays(db)) * DAY);
  let songs = 0;
  let replays = 0;
  const oldSongs = await db.select({ id: radioSongs.id }).from(radioSongs).where(and(isNotNull(radioSongs.deletedAt), lt(radioSongs.deletedAt, cutoff))).orderBy(asc(radioSongs.deletedAt)).limit(limit);
  for (const s of oldSongs) if ((await purgeSong(db, s.id)) === "purged") songs++;
  const left = limit - oldSongs.length;
  if (left > 0) {
    const oldReplays = await db.select({ id: radioReplays.id }).from(radioReplays).where(and(isNotNull(radioReplays.deletedAt), lt(radioReplays.deletedAt, cutoff))).orderBy(asc(radioReplays.deletedAt)).limit(left);
    for (const r of oldReplays) if ((await purgeReplay(db, r.id)) === "purged") replays++;
  }
  return { songs, replays };
}
