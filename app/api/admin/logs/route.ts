import { NextRequest, NextResponse } from "next/server";
import { desc, eq, lt } from "drizzle-orm";
import { auditLog, siteLogs } from "@/db/schema";
import { getDb } from "@/db";
import { requireStaff } from "@/lib/admin-auth";
import { canConfigureSite } from "@/lib/rbac";
import { noStore } from "@/lib/radio/store";

export const runtime = "edge";

/**
 * Admin > Logs (Site Administrators). ?tab=errors (default): the error log, newest first, up to 100 (?area= filters).
 * ?tab=activity: the audit log (who did what), 100 at a time; ?before=<id> gives the next page.
 * One indexed read per request, no polling.
 */
export async function GET(request: NextRequest) {
  const auth = await requireStaff(request, canConfigureSite, "Forbidden: Site Administrator role required");
  if ("error" in auth) return auth.error;
  const d1 = (process.env as any).DB as D1Database;
  if (!d1) return NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  const db = getDb(d1);
  const q = request.nextUrl.searchParams;
  if (q.get("tab") === "activity") {
    const via = q.get("via");
    const before = Number(q.get("before"));
    const rows = await db
      .select()
      .from(auditLog)
      .where(before ? lt(auditLog.id, before) : undefined)
      .orderBy(desc(auditLog.id))
      .limit(101);
    const filtered = via === "ai" || via === "web" ? rows.filter((r) => r.via === via) : rows;
    const page = filtered.slice(0, 100);
    return NextResponse.json(
      { activity: page.map((a) => ({ id: a.id, at: a.at, who: a.actorLabel, via: a.via, action: a.action, summary: a.summary, status: a.status })), next: rows.length > 100 ? rows[99].id : null },
      { headers: noStore }
    );
  }
  const area = q.get("area");
  const rows = await db.select().from(siteLogs).where(area ? eq(siteLogs.area, area) : undefined).orderBy(desc(siteLogs.lastAt)).limit(100);
  return NextResponse.json({ errors: rows.map(({ fingerprint: _f, ...r }) => r) }, { headers: noStore });
}
