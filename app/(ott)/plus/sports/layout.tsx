import type { Metadata } from "next";
import { STATIC_CARDS } from "@/lib/og/cards";
import { shareMeta } from "@/lib/og/meta";
import { OOFERR_PREVIEW } from "@/lib/og/partner";
import { ooferrIsMainSports } from "@/lib/partners/ooferr-main";

export const runtime = "edge";

const sports: Metadata = {
  title: { absolute: "Sports | FTN+" },
  description: "Fixtures, results and standings for FTN Sports leagues and series.",
  ...shareMeta({ title: "Sports | FTN+", description: "Fixtures, results and standings for FTN Sports leagues and series.", siteName: "FTN+", image: STATIC_CARDS.sports }),
};

// With Ooferr as the main Sports page (Settings > Site), this address previews like their hub.
export async function generateMetadata(): Promise<Metadata> {
  if (await ooferrIsMainSports()) return OOFERR_PREVIEW;
  return sports;
}

export default function SportsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
