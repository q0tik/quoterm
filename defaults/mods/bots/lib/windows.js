// The card and the import window, one of each. Opening a window whose `key`
// is already open would replace it in place, and the runtime then drops the
// replaced copy's pending work (its reads never finish: "Loading…" forever).
// So the open one is closed first, then a fresh one opens where it was.
import { closeOverlay, openOverlay, setShared, shared } from "herdr";

/** The open windows by key: `{ [key]: { id, run } }`; `run` is this app start's. */
export const KEY_WINDOWS = "quoterm.bots.windows";
// Module code runs once per app start (and reload); an id from another run means nothing now.
const RUN = `${Date.now()}-${Math.random()}`;

/** Opens `spec` (an overlay with a `key`), closing the one with that key first. Not from render.
 *  `sleep` (a cx's) lets the closed copy go before the new one opens. */
export async function openWindow(spec, sleep = null) {
  const open = { ...(shared(KEY_WINDOWS) ?? {}) };
  const was = open[spec.key];
  if (was && was.run === RUN) {
    closeOverlay(was.id);
    if (sleep) await sleep(150);
  }
  const id = openOverlay(spec);
  open[spec.key] = { id, run: RUN };
  setShared(KEY_WINDOWS, open);
  return id;
}
