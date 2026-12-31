// A viewer's player is playing a stream FTN+ doesn't show as live yet. The browser is not believed: YouTube is
// asked, and only then is the channel synced.
import { eq, sql } from "drizzle-orm";
import type { DbClient } from "@/db";
import { broadcasts, siteSettings, videos, youtubeSchedule } from "@/db/schema";
import { syncYouTubeChannel } from "@/lib/youtube";

const ASK_EVERY_MS = 30_000; // at most one question to YouTube (one quota unit) in this time, for all viewers

/** True when the video is live on FTN+ once this returns. */
export async function reportLive(db: DbClient, id: string, apiKey = process.env.YOUTUBE_API_KEY): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return false;
  const [row] = await db.select({ isLive: videos.isLive }).from(videos).where(eq(videos.youtubeId, id)).limit(1);
  if (row) return !!row.isLive;
  if (!apiKey) return false;

  // Only videos on the schedule are worth asking about.
  const [tracked] = await db.select({ id: youtubeSchedule.youtubeId }).from(youtubeSchedule).where(eq(youtubeSchedule.youtubeId, id)).limit(1);
  const [filed] = tracked ? [tracked] : await db.select({ id: broadcasts.youtubeId }).from(broadcasts).where(eq(broadcasts.youtubeId, id)).limit(1);
  if (!filed) return false;

  // Claim the turn in one statement, so viewers reporting at once make one request.
  const now = Date.now();
  const claimed = await db
    .insert(siteSettings)
    .values({ key: "live_report_asked", valueJson: String(now), updatedAt: new Date(now) })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { valueJson: String(now), updatedAt: new Date(now) },
      setWhere: sql`CAST(${siteSettings.valueJson} AS INTEGER) <= ${now - ASK_EVERY_MS}`,
    })
    .returning({ key: siteSettings.key });
  if (claimed.length === 0) return false;

  const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?key=${apiKey}&id=${id}&part=snippet`);
  if (!res.ok) return false;
  const item = ((await res.json()) as any).items?.[0];
  if (item?.snippet?.liveBroadcastContent !== "live") return false;

  // Only channels FTN+ already carries: a video staff linked from elsewhere must not import that channel.
  const channelId = item.snippet.channelId as string;
  const [known] = await db.select({ id: videos.id }).from(videos).where(eq(videos.channelId, channelId)).limit(1);
  if (!known) return false;
  await syncYouTubeChannel(db, channelId, apiKey, undefined, [id]);
  const [after] = await db.select({ isLive: videos.isLive }).from(videos).where(eq(videos.youtubeId, id)).limit(1);
  return !!after?.isLive;
}
