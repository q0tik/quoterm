// What the core says (bots, items, bots' pictures), asked once for every copy
// on screen: the strip and the window open together still ask once per
// POLL_MS. Module state is shared by the copies of one build (AGENTS.md:
// module code runs once per source version); a reload starts it over.

const fresh = () => ({ at: -Infinity, polls: 0, bots: null, items: [], avatars: {}, inflight: null });
let feed = fresh();

/** The latest answers: `{ at, polls, bots, items, avatars }`. */
export const current = () => feed;

/** For tests: forget everything. */
export const resetFeed = () => { feed = fresh(); };

/**
 * The answers no older than `maxAge` ms: a copy asking while another's call is
 * on its way waits for that one; one asking soon after gets the same answers.
 * `ask(polls)` makes the calls and returns `{ bots, items, avatars? }`
 * (`polls`: how many looks came before, to look at pictures now and then).
 */
export async function refresh(now, maxAge, ask) {
  if (feed.inflight) return feed.inflight;
  if (now - feed.at < maxAge) return feed;
  const mine = feed;
  mine.inflight = (async () => {
    try {
      const got = await ask(mine.polls);
      Object.assign(mine, { bots: got.bots, items: got.items, ...(got.avatars ? { avatars: got.avatars } : {}), at: now, polls: mine.polls + 1 });
    } finally {
      mine.inflight = null;
    }
    return mine;
  })();
  return mine.inflight;
}
