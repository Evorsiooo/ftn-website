// Title and channel for a YouTube video that isn't in the library, such as a stream that hasn't started:
// from its schedule entry when it has one, else from YouTube's oEmbed.
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { broadcasts, videos, youtubeSchedule } from "@/db/schema";

export async function findUnlistedVideo(youtubeId: string) {
  const oembed = async () => {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${youtubeId}`)}`);
    return res.ok ? ((await res.json()) as { title?: string; author_name?: string }) : null;
  };
  try {
    const d1 = (process.env as any).DB as D1Database;
    if (d1) {
      const db = getDb(d1);
      const [row] = await db
        .select({ title: broadcasts.title, channelTitle: broadcasts.presenter, channelLogoUrl: broadcasts.artUrl, channelId: youtubeSchedule.channelId })
        .from(youtubeSchedule)
        .innerJoin(broadcasts, eq(broadcasts.youtubeId, youtubeSchedule.youtubeId))
        .where(eq(youtubeSchedule.youtubeId, youtubeId))
        .limit(1);
      if (row?.title) {
        // The channel's name and logo as its other videos have them: an entry that staff filed under a
        // show keeps neither.
        const [known] = await db
          .select({ title: videos.channelTitle, logo: videos.channelLogoUrl })
          .from(videos)
          .where(eq(videos.channelId, row.channelId))
          .limit(1);
        return {
          title: row.title,
          channelTitle: known?.title || row.channelTitle || "",
          channelLogoUrl: known?.logo || row.channelLogoUrl || "",
          channelId: row.channelId,
        };
      }
    }
  } catch {}
  try {
    const data = await oembed();
    if (data?.title) return { title: data.title, channelTitle: data.author_name ?? "", channelLogoUrl: "", channelId: "" };
  } catch {}
  return null;
}
