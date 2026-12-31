import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { reportLive } from "@/lib/live-report";

export const runtime = "edge";

// Public: the watch page says its player is playing a stream that isn't marked live. See lib/live-report.ts.
export async function POST(request: NextRequest) {
  try {
    const d1 = (process.env as any).DB as D1Database;
    const { id } = (await request.json()) as { id?: unknown };
    if (!d1 || typeof id !== "string") return NextResponse.json({ live: false });
    return NextResponse.json({ live: await reportLive(getDb(d1), id) });
  } catch (err) {
    console.error("Live report failed:", err);
    return NextResponse.json({ live: false });
  }
}
