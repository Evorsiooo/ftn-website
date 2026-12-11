import { NextRequest, NextResponse } from "next/server";
import { desc, isNotNull } from "drizzle-orm";
import { radioReplays, radioSongs } from "@/db/schema";
import { failure, radioAdmin } from "@/lib/radio/admin-route";
import { getRetentionDays, purgeReplay, purgeSong, restoreReplay, restoreSong, setRetentionDays } from "@/lib/radio/trash";
import { writeAudit } from "@/lib/audit";

export const runtime = "edge";

/** What is in the Trash (read through the deleted_at indexes), and how long items are kept. */
export async function GET(request: NextRequest) {
  const ctx = await radioAdmin(request);
  if ("error" in ctx) return ctx.error;
  try {
    const [retentionDays, songs, replays] = await Promise.all([
      getRetentionDays(ctx.db),
      ctx.db
        .select({ id: radioSongs.id, title: radioSongs.title, artist: radioSongs.artist, thumbnail: radioSongs.thumbnailUrl, bytes: radioSongs.bytes, deletedAt: radioSongs.deletedAt })
        .from(radioSongs)
        .where(isNotNull(radioSongs.deletedAt))
        .orderBy(desc(radioSongs.deletedAt))
        .limit(500),
      ctx.db
        .select({ id: radioReplays.id, title: radioReplays.title, startedAt: radioReplays.startedAt, deletedAt: radioReplays.deletedAt })
        .from(radioReplays)
        .where(isNotNull(radioReplays.deletedAt))
        .orderBy(desc(radioReplays.deletedAt))
        .limit(200),
    ]);
    return NextResponse.json({
      retentionDays,
      songBytes: songs.reduce((n, s) => n + (s.bytes ?? 0), 0),
      songs: songs.map((s) => ({ ...s, deletedAt: s.deletedAt!.getTime() })),
      replays: replays.map((r) => ({ ...r, startedAt: r.startedAt.getTime(), deletedAt: r.deletedAt!.getTime() })),
    });
  } catch (err) {
    return failure(err, "Could not load the Trash");
  }
}

/**
 * { action: "restore" | "purge", type: "song" | "replay", id }, { action: "empty" } (everything for good), or
 * { retentionDays } (1 to 365).
 */
export async function POST(request: NextRequest) {
  const ctx = await radioAdmin(request);
  if ("error" in ctx) return ctx.error;
  const body = (await request.json().catch(() => ({}))) as { action?: unknown; type?: unknown; id?: unknown; retentionDays?: unknown };
  const audit = (action: string, summary: string) =>
    writeAudit(ctx.db, { userId: ctx.user.id, actorLabel: ctx.user.robloxUsername, via: "web", action, summary, status: "ok" });
  try {
    if (body.retentionDays !== undefined) {
      const days = Number(body.retentionDays);
      if (!Number.isInteger(days) || days < 1 || days > 365) return NextResponse.json({ error: "Keep items for 1 to 365 days." }, { status: 400 });
      await setRetentionDays(ctx.db, days);
      await audit("radio.trash.retention", `Trash keeps items for ${days} days`);
      return NextResponse.json({ ok: true, retentionDays: days });
    }
    if (body.action === "empty") {
      let songs = 0;
      let replays = 0;
      let busy = 0;
      // the same ones the Trash view lists; a few hundred at most, each a few small requests
      for (const s of await ctx.db.select({ id: radioSongs.id }).from(radioSongs).where(isNotNull(radioSongs.deletedAt)).limit(100)) {
        const r = await purgeSong(ctx.db, s.id);
        if (r === "purged") songs++;
        else if (r === "busy") busy++;
      }
      for (const r of await ctx.db.select({ id: radioReplays.id }).from(radioReplays).where(isNotNull(radioReplays.deletedAt)).limit(50)) {
        if ((await purgeReplay(ctx.db, r.id)) === "purged") replays++;
      }
      await audit("radio.trash.empty", `Emptied the Trash: ${songs} songs, ${replays} replays removed for good`);
      return NextResponse.json({ ok: true, songs, replays, busy });
    }
    const id = typeof body.id === "string" ? body.id : "";
    if (!id || (body.type !== "song" && body.type !== "replay") || (body.action !== "restore" && body.action !== "purge")) {
      return NextResponse.json({ error: "Send action (restore or purge), type (song or replay) and id." }, { status: 400 });
    }
    if (body.action === "restore") {
      const ok = body.type === "song" ? await restoreSong(ctx.db, id) : await restoreReplay(ctx.db, id);
      if (!ok) return NextResponse.json({ error: "That item is not in the Trash." }, { status: 404 });
      await audit(`radio.trash.restore_${body.type}`, `Restored ${body.type} ${id} from the Trash`);
      return NextResponse.json({ ok: true });
    }
    if (body.type === "song") {
      const r = await purgeSong(ctx.db, id);
      if (r === "missing") return NextResponse.json({ error: "That song is not in the Trash." }, { status: 404 });
      if (r === "busy") return NextResponse.json({ error: "This song is playing or lined up on the radio. Try again once it has played." }, { status: 409 });
    } else if ((await purgeReplay(ctx.db, id)) === "missing") {
      return NextResponse.json({ error: "That replay is not in the Trash." }, { status: 404 });
    }
    await audit(`radio.trash.purge_${body.type}`, `Deleted ${body.type} ${id} for good`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failure(err, "Could not update the Trash");
  }
}
