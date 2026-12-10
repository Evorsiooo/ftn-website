import { NextRequest, NextResponse } from "next/server";
import { getDb, type DbClient } from "@/db";
import { requireStaff } from "@/lib/admin-auth";
import type { RobloxUser } from "@/lib/auth";
import { canManageRadio } from "@/lib/rbac";
import { logEvent } from "@/lib/logs";
import { DownloaderError } from "./library";
import { StudioError } from "./studio";

/** Broadcast role (or leadership) and the database, or a ready-made error response. */
export async function radioAdmin(request: NextRequest): Promise<{ user: RobloxUser; db: DbClient } | { error: NextResponse }> {
  const auth = await requireStaff(request, canManageRadio, "Forbidden: Broadcast Division role required");
  if ("error" in auth) return auth;
  const d1 = (process.env as any).DB as D1Database;
  if (!d1) return { error: NextResponse.json({ error: "Database unavailable" }, { status: 500 }) };
  return { user: auth.user, db: getDb(d1) };
}

export async function failure(err: unknown, fallback: string) {
  if (err instanceof DownloaderError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error(fallback, err);
  const reason = String((err as any)?.message || "unknown error").slice(0, 300);
  // kept in Admin > Logs (awaited: a write started after the answer is sent can be cut off)
  const d1 = (process.env as any).DB as D1Database | undefined;
  if (d1) await logEvent(getDb(d1), { area: "route", message: `${fallback}: ${reason}` });
  // staff-only routes: the real reason is shown, not just the fallback
  return NextResponse.json({ error: `${fallback}: ${reason}` }, { status: 500 });
}

/** A StudioError's message and status, or a generic failure. */
export async function studioFailure(err: unknown, fallback: string) {
  if (err instanceof StudioError) return NextResponse.json({ error: err.message }, { status: err.status });
  return failure(err, fallback);
}

/** Any signed-in user (Roblox), with the database, or a ready-made error response. */
export async function radioUser(request: NextRequest): Promise<{ user: RobloxUser; db: DbClient } | { error: NextResponse }> {
  const auth = await requireStaff(request, () => true, "Sign in with Roblox first");
  if ("error" in auth) return auth;
  const d1 = (process.env as any).DB as D1Database;
  if (!d1) return { error: NextResponse.json({ error: "Database unavailable" }, { status: 500 }) };
  return { user: auth.user, db: getDb(d1) };
}


