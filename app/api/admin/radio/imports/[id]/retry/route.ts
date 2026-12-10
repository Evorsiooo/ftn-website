import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { radioImports } from "@/db/schema";
import { failure, radioAdmin } from "@/lib/radio/admin-route";
import { FINAL_STATES, logRadioError, startJob } from "@/lib/radio/library";

export const runtime = "edge";

// Retry an import that failed or finished with failed songs: the same link is sent to the downloader again as
// a new import with the same playlist and collection. Songs it already has are skipped, so only the missing ones download.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await radioAdmin(request);
  if ("error" in ctx) return ctx.error;
  const { id } = await params;
  try {
    const [row] = await ctx.db.select().from(radioImports).where(eq(radioImports.id, id));
    if (!row) return NextResponse.json({ error: "Import not found" }, { status: 404 });
    if (!FINAL_STATES.includes(row.state)) return NextResponse.json({ error: "That import is still running." }, { status: 409 });
    if (row.state === "done" && !row.failed) return NextResponse.json({ error: "Nothing failed in that import." }, { status: 409 });
    try {
      const { jobId, job } = await startJob(ctx.db, row.url, null);
      const now = new Date();
      const [created] = await ctx.db
        .insert(radioImports)
        .values({ id: jobId, url: row.url, playlistId: row.playlistId, position: row.position, state: job.state, title: job.title ?? row.title, total: job.total, collectionOf: row.collectionOf, autodj: row.autodj, createdBy: ctx.user.id, createdAt: now, updatedAt: now })
        .returning();
      return NextResponse.json({ import: { ...created, review: [], failures: [] } }, { status: 201 });
    } catch (err: any) {
      await logRadioError(ctx.db, "import", `Retry failed: ${err?.message || "unknown error"}`, row.url, row.id);
      throw err;
    }
  } catch (err) {
    return failure(err, "Could not retry the import");
  }
}
