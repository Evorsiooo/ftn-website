import type { DbClient } from "@/db";
import { forgetSetting, getStreamConfig } from "@/lib/radio";
import { syncRadioLive } from "./live";
import { liveStudio, publishProgram } from "./program";
import { endSession } from "./studio";

/**
 * Whether the webradio is open (Settings > Radio; "webradioEnabled" in main_config). Closed means nothing
 * radio runs: players stop, the running order isn't extended, no show airs, nobody can go on air, and the
 * cron leaves Icecast alone. The song library and past replays still work.
 */
export async function radioOpen(db: DbClient): Promise<boolean> {
  return (await getStreamConfig(db)).webradioEnabled;
}

export const RADIO_CLOSED = "The radio is temporarily closed.";

/** Right after the switch is saved: ends the Studio show and tells every player (radio/live.json). */
export async function applyRadioOpen(db: DbClient): Promise<void> {
  forgetSetting("main_config");
  if (!(await radioOpen(db))) {
    const s = await liveStudio(db);
    if (s) await endSession(db, s.id, false);
  }
  await syncRadioLive(db);
  await publishProgram(db);
}
