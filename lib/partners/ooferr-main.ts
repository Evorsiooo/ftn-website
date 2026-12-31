import { getDb } from "@/db";
import { siteSettings } from "@/db/schema";
import { eq } from "drizzle-orm";

/** Server side: is the Ooferr hub the main Sports page (Settings > Site)? */
export async function ooferrIsMainSports(): Promise<boolean> {
  try {
    const d1 = (process.env as any).DB as D1Database;
    if (!d1) return false;
    const rows = await getDb(d1).select().from(siteSettings).where(eq(siteSettings.key, "main_config")).limit(1);
    return !!rows[0] && JSON.parse(rows[0].valueJson).ooferrMainSports === true;
  } catch {
    return false;
  }
}
