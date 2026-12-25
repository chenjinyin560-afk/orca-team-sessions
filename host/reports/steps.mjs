/**
 * What was done last before something went wrong: names alone, how long each took and whether it worked. What was asked
 * for with it is never noted. They are told only together with an error; until then they are in memory and nowhere else.
 * Also in the panel, so nothing here needs Node.
 */
export const MOST_STEPS = 50
/** Only a request that went well and took no longer is one of many that say nothing by themselves. */
const QUICK = 1_000
/** How often the same may have failed: the first time, and the last ones. */
const OF_ONE_KIND = 4

/** @typedef {{ at: number, what: string, ms?: number, ok?: boolean }} Step */

export class Steps {
  #now
  /** @type {Step[]} */
  #steps = []

  /** @param {() => number} [now] */
  constructor(now = Date.now) {
    this.#now = now
  }

  /**
   * What is asked for every few seconds would soon be all there is: of a quick request that went well, only the last one stays.
   * @param {string} what @param {number} [ms] @param {boolean} [ok]
   */
  add(what, ms, ok) {
    if (ok && ms !== undefined && ms < QUICK) this.#steps = this.#steps.filter((one) => one.what !== what || !one.ok || (one.ms ?? QUICK) >= QUICK)
    // What fails is tried again every few seconds while the server is away.
    const failed = ok === false ? this.#steps.filter((one) => one.what === what && one.ok === false) : []
    if (failed.length >= OF_ONE_KIND) this.#steps.splice(this.#steps.indexOf(failed[1]), 1)
    this.#steps.push({ at: this.#now(), what, ...(ms !== undefined && { ms: Math.round(ms) }), ...(ok !== undefined && { ok }) })
    if (this.#steps.length > MOST_STEPS) this.#steps.shift()
  }

  /** @returns {Step[]} */
  list() {
    return [...this.#steps]
  }
}
