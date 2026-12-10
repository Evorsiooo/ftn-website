import { and, eq, gt, sql } from "drizzle-orm";
import type { DbClient } from "@/db";
import { siteLogs } from "@/db/schema";
import { redactSecrets } from "@/lib/audit";

/**
 * The site's error log (Admin > Logs). Written only when something fails, never on success.
 * - The same failure (area + message start) within 10 minutes is one line with a count: one indexed UPDATE, no new row.
 * - At most 1000 lines and 30 days are kept; older ones are removed when a new line is written (the last_at index,
 *   at most ~1000 rows touched).
 * - Never throws: a failed log must not fail the action.
 */
export type LogArea = "download" | "import" | "studio" | "library" | "radio" | "route" | "sync" | "client";
const MERGE_MS = 10 * 60_000;
const KEEP_LINES = 1000;
const KEEP_MS = 30 * 24 * 3600_000;

async function fingerprint(area: string, message: string): Promise<string> {
  const data = new TextEncoder().encode(`${area}|${message.replace(/[0-9a-f-]{8,}|\d+/gi, "#").slice(0, 160)}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", data));
  return Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function logEvent(
  db: DbClient,
  e: { area: LogArea; level?: "error" | "warning"; message: string; detail?: unknown; importId?: string | null; userId?: string | null }
): Promise<void> {
  try {
    const now = new Date();
    const message = String(e.message || "Unknown error").slice(0, 3000);
    const fp = await fingerprint(e.area, message);
    const merged = await db
      .update(siteLogs)
      .set({ count: sql`${siteLogs.count} + 1`, lastAt: now })
      .where(and(eq(siteLogs.fingerprint, fp), gt(siteLogs.lastAt, new Date(now.getTime() - MERGE_MS))))
      .returning({ id: siteLogs.id });
    if (merged.length) return;
    const detail = e.detail === undefined || e.detail === null ? null : typeof e.detail === "string" ? e.detail : JSON.stringify(redactSecrets(e.detail));
    await db.insert(siteLogs).values({
      id: crypto.randomUUID(),
      area: e.area,
      level: e.level ?? "error",
      message,
      detail: detail ? detail.slice(0, 1500) : null,
      importId: e.importId ?? null,
      userId: e.userId ?? null,
      fingerprint: fp,
      createdAt: now,
      lastAt: now,
    });
    await db.run(sql`DELETE FROM site_logs WHERE last_at < ${Math.floor((now.getTime() - KEEP_MS) / 1000)} OR id IN (SELECT id FROM site_logs ORDER BY last_at DESC LIMIT -1 OFFSET ${KEEP_LINES})`);
  } catch (err) {
    console.error("Could not write the site log", err);
  }
}
