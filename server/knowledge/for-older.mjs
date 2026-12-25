/**
 * What a plugin before 0.2.0-beta.5 goes through as it draws the page 知识, and what nothing comes in any more: votes, trials, what
 * was to be put an end to. Without these it cannot draw the page at all, and not everybody has a new plugin on the day that the
 * server is a newer one. The plugins of now read none of it. (One thing cannot be the same for both: of a night that did not come to
 * its end, `written` was a list and is a number.)
 */
export const OLDER = {
  page: { roots: [] },
  entry: { isCuring: false, origin: 'night', counts: { looked: 0, useful: 0, wrong: 0 }, wrong: null, cured: null, trial: null, doubt: null },
  proposal: { isOwn: false, by: null, doubts: [] },
  detail: { said: [], seen: [] },
  change: { black: null },
  used: { state: 'on', mine: null },
  standard: { trials: [], sessions: [] }
}
