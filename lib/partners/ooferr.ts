// Ooferr Sports, FTN's sports partner. FTN+ shows their broadcasts and branding; everything else
// (game pages, tables, rankings) stays on their site and is linked to.

export const OOFERR_SITE = "https://ooferr-sports.vercel.app";
export const OOFERR_CHANNEL_ID = "UCUeecf085TlKx_W0x27A22A";
export const OOFERR_ART = "/partners/ooferr";

export type Competition = { group: "bfc" | "prospects" | "rmma" | "hockey" | "other"; name: string | null; path: string; color: string };

const BFC = "#f26522";
const PROSPECTS = "#aa00ff";
const RMMA = "#e20105";
const BLUE = "#2020cf";

/** Which competition a broadcast belongs to, read from its title, and that competition's page on their site. */
export function competition(title: string): Competition {
  const t = title || "";
  const side = /\bnorth\b/i.test(t) ? "North" : /\bsouth\b/i.test(t) ? "South" : null;
  const league = (group: Competition["group"], name: string, slug: string, color: string): Competition => ({ group, name, path: `/league/${slug}`, color });
  if (/\b(BMHL|LNH)\b|hockey/i.test(t)) return { group: "hockey", name: null, path: "/", color: BLUE };
  if (/\bRMMA\b/i.test(t)) return league("rmma", "RMMA", "rmma", RMMA);
  if (/prospects|\bBFP\b/i.test(t)) {
    return side
      ? league("prospects", `Prospects ${side}`, `blox-football-prospects-${side.toLowerCase()}`, PROSPECTS)
      : { group: "prospects", name: "Prospects", path: "/standings", color: PROSPECTS };
  }
  if (/division two|\bD2[NS]\b/i.test(t) && side) return league("bfc", `BFC Division Two ${side}`, `bfc-division-two-${side.toLowerCase()}`, BFC);
  if (/BFC.*division one|division one.*BFC|\bBFCD1\b/i.test(t)) return league("bfc", "BFC Division One", "bfc-division-one", BFC);
  if (/BFC vase/i.test(t)) return league("bfc", "BFC Vase", "bfc-vase", BFC);
  if (/BFC cup/i.test(t)) return league("bfc", "BFC Cup", "bfc-cup", BFC);
  if (/\bBFC\b/i.test(t)) return { group: "bfc", name: "BFC", path: "/standings", color: BFC };
  return { group: "other", name: null, path: "/", color: BLUE };
}

/** "BFC on Ooferr Sports | Kingsley United vs Holy City | BFC Division Two North" → the two sides. */
export function matchName(title: string): string {
  const part = (title || "").split(/\s*\|\s*|\s+[-–]\s+/).find((p) => /\svs\.?\s/i.test(p));
  return (part ?? title).replace(/\s*\([^)]*\)\s*$/, "").replace(/\svs\.?\s/i, " vs ").trim();
}

/** A link to their site written into a description: how staff point a broadcast at its game page. */
export function ooferrLink(text: string | null | undefined): string | null {
  const m = (text || "").match(/https:\/\/ooferr-sports\.vercel\.app\/[^\s<>()"']*/);
  return m ? m[0].replace(/[.,;:!?]+$/, "") : null;
}

/** Where "more about this broadcast" goes: the pasted game or event page, else the competition's page. */
export function ooferrTarget(title: string, pasted: string | null): { href: string; label: string; note: string } {
  const c = competition(title);
  if (pasted && /\/(game|event)\//.test(pasted)) {
    return pasted.includes("/event/")
      ? { href: pasted, label: "Event page", note: "The fight card is on Ooferr Sports" }
      : { href: pasted, label: "Match page", note: "Line-ups, table and form are on Ooferr Sports" };
  }
  if (pasted) return { href: pasted, label: "Visit Ooferr Sports", note: "More on Ooferr Sports" };
  if (c.group === "rmma") return { href: OOFERR_SITE + c.path, label: "RMMA page", note: "Fight cards and rankings are on Ooferr Sports" };
  if (c.path !== "/") return { href: OOFERR_SITE + c.path, label: "League page", note: "Fixtures and table are on Ooferr Sports" };
  return { href: OOFERR_SITE, label: "Visit Ooferr Sports", note: "More on Ooferr Sports" };
}

/** Whether a schedule entry is one of theirs: their video, a link to their site, or one of their competitions. */
export function isOoferrBroadcast(b: { title: string; description?: string | null; youtubeId?: string | null }, theirVideos: Set<string>) {
  return (
    (!!b.youtubeId && theirVideos.has(b.youtubeId)) || !!ooferrLink(b.description) || /ooferr|\b(BFC|BFP|RMMA)\b/i.test(b.title)
  );
}
