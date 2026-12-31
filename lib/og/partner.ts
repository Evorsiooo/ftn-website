import type { Metadata } from "next";
import { STATIC_CARDS } from "./cards";
import { shareMeta } from "./meta";

const title = "Sports with Ooferr Sports | FTN+";
const description = "Matches, replays and fixtures from FTN's sports partner, Ooferr Sports, on FTN+.";

/** Title and link preview of the Ooferr hub, and of /plus/sports when the hub is shown there. */
export const OOFERR_PREVIEW: Metadata = {
  title: { absolute: title },
  description,
  ...shareMeta({ title, description, siteName: "FTN+", image: STATIC_CARDS.ooferr }),
};
