import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { getDb } from "@/db";
import { getSecureRadioSettings, getStreamConfig, isRotationDue, rotateBroadcastPassword } from "@/lib/radio";

export const runtime = "edge";

// Called hourly by the Cloudflare cron Worker (SCHEDULE_CRON_SECRET) and the GitHub workflow
// (RADIO_CRON_SECRET). Rotates only when the configured automatic schedule says a rotation is due.
export async function POST(request: NextRequest) {
  const accepted = [process.env.SCHEDULE_CRON_SECRET, process.env.RADIO_CRON_SECRET].filter(Boolean) as string[];
  const provided = request.headers.get("x-cron-secret");
  if (!provided || !accepted.some((secret) => safeEqual(provided, secret))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const d1 = (process.env as any).DB as D1Database;
  if (!d1) return NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  const db = getDb(d1);

  if (!(await getStreamConfig(db)).webradioEnabled) return NextResponse.json({ rotated: false, closed: true });

  const secure = await getSecureRadioSettings(db);
  if (!isRotationDue(secure)) return NextResponse.json({ rotated: false });

  const result = await rotateBroadcastPassword(db);
  if (!result.ok) return NextResponse.json({ rotated: false, error: result.error }, { status: 502 });
  return NextResponse.json({ rotated: true });
}
