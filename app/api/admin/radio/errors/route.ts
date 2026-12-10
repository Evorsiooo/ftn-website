import { NextRequest, NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { radioErrors } from "@/db/schema";
import { failure, radioAdmin } from "@/lib/radio/admin-route";
import { noStore } from "@/lib/radio/store";

export const runtime = "edge";

/** The radio's error log, newest first (the last 100): failed songs and a downloader that couldn't be reached. */
export async function GET(request: NextRequest) {
  const ctx = await radioAdmin(request);
  if ("error" in ctx) return ctx.error;
  try {
    const errors = await ctx.db.select().from(radioErrors).orderBy(desc(radioErrors.createdAt)).limit(100);
    return NextResponse.json({ errors }, { headers: noStore });
  } catch (err) {
    return failure(err, "Could not load the error log");
  }
}
