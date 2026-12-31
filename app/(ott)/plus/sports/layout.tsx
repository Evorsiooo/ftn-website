import type { Metadata } from "next";
import { STATIC_CARDS } from "@/lib/og/cards";
import { shareMeta } from "@/lib/og/meta";
import { OOFERR_PREVIEW } from "@/lib/og/partner";
import { getDb } from "@/db";
import { siteSettings } from "@/db/schema";
import { eq } from "drizzle-orm";

export const runtime = "edge";

const sports: Metadata = {
  title: { absolute: "Sports | FTN+" },
  description: "Fixtures, results and standings for FTN Sports leagues and series.",
  ...shareMeta({ title: "Sports | FTN+", description: "Fixtures, results and standings for FTN Sports leagues and series.", siteName: "FTN+", image: STATIC_CARDS.sports }),
};

// With Ooferr as the main Sports page (Settings > Site), this address previews like their hub.
export async function generateMetadata(): Promise<Metadata> {
  try {
    const d1 = (process.env as any).DB as D1Database;
    if (d1) {
      const rows = await getDb(d1).select().from(siteSettings).where(eq(siteSettings.key, "main_config")).limit(1);
      if (rows[0] && JSON.parse(rows[0].valueJson).ooferrMainSports === true) return OOFERR_PREVIEW;
    }
  } catch {}
  return sports;
}

export default function SportsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
