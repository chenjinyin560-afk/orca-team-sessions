/** Since which versions Claude Code does something that counts here: tried with the real ones on 2026-12-25, on Linux, and the newest of these on Windows as well. */

/** When it asks its owner something while words stand in its input box, the box stays, nothing is chosen, and Enter sends the words. Before that the question covered the box, and Enter took its first entry. 2.1.318 and 2.1.333 do that; 2.1.352 and 2.1.358 do not, and the sentence that says so on the screen is in the program since this one. */
export const LEAVES_THE_BOX = '2.1.339'
/** Ctrl+X Ctrl+S sends what stands in the box; the oldest that was tried. */
export const HAS_SEND_NOW = '2.1.287'

/** Whether a version is from before another one. One that nobody knows is not said to be. @param {string | undefined} version @param {string} than */
export function isBefore(version, than) {
  const [one, other] = [version, than].map((all) => /^(\d+)\.(\d+)\.(\d+)/.exec(all ?? '')?.slice(1).map(Number))
  if (!one) return false
  const at = one.findIndex((part, nth) => part !== other[nth])
  return at !== -1 && one[at] < other[at]
}
