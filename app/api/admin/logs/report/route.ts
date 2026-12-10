import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireStaff } from "@/lib/admin-auth";
import { logEvent } from "@/lib/logs";

export const runtime = "edge";

/** An error the admin pages caught in the browser (Studio, Library): any staff, { area, message, detail }. Merged and capped like every log line. */
export async function POST(request: NextRequest) {
  const auth = await requireStaff(request, (roles) => (roles ?? []).length > 0, "Forbidden");
  if ("error" in auth) return auth.error;
  const d1 = (process.env as any).DB as D1Database;
  if (!d1) return NextResponse.json({ ok: false }, { status: 500 });
  const body = (await request.json().catch(() => null)) as { area?: unknown; message?: unknown; detail?: unknown } | null;
  const area = body?.area === "studio" || body?.area === "library" ? body.area : "client";
  const message = typeof body?.message === "string" ? body.message.slice(0, 500) : "";
  if (!message) return NextResponse.json({ ok: false }, { status: 400 });
  await logEvent(getDb(d1), { area, message, detail: typeof body?.detail === "string" ? body.detail.slice(0, 500) : null, userId: auth.user.id });
  return NextResponse.json({ ok: true });
}
