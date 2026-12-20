import { NextRequest, NextResponse } from "next/server";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { radioShows } from "@/db/schema";
import { requireStaff } from "@/lib/admin-auth";
import { canManagePosts } from "@/lib/rbac";

export const runtime = "edge";

/** The radio shows (name and logo), so a clip made from a file can use one's name and logo. */
export async function GET(request: NextRequest) {
  const auth = await requireStaff(request, canManagePosts, "Forbidden: Staff permissions required");
  if ("error" in auth) return auth.error;
  const d1 = (process.env as any).DB as D1Database;
  if (!d1) return NextResponse.json({ shows: [] });
  const rows = await getDb(d1).select({ id: radioShows.id, name: radioShows.name, art: radioShows.artUrl }).from(radioShows).orderBy(asc(radioShows.name));
  return NextResponse.json({ shows: rows });
}
