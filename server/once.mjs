/**
 * A message goes to the computer of its session once, however often its author's program brings it: that does so when it did
 * not hear what became of it. What became of the last ones is known here by the names that those programs gave them. The
 * computer knows it as well, but has it only for as long as its program runs, and an older one may not have it at all.
 */
import { now } from './clock.mjs'

/** Sending again happens within minutes. */
const REMEMBERED = 2_000
/** Nobody knows of these whether the message is in the session: the computer is asked, which may. */
const UNSURE = ['timeout', 'unsure']

export function createOnce() {
  /** Message -> how it goes right now. */
  const going = new Map()
  /** Message -> what was answered: it is in its session, or waits to get in; or null, as nobody knows. One that surely is not there, is not in here, and may go once more. */
  const known = new Map()
  /** Of what was brought before this, nothing is known by its not being in here. */
  let knowsSince = now()
  return { pass, isKnown, hasArrived }

  /**
   * @template {{ queued?: object }} T
   * @param {string} id the name that its author's program gave it, with whose it is and where it goes: the same name for another session is another message
   * @param {() => Promise<T>} send puts it into its session, or fails when that did not work
   * @param {(queued: object) => boolean} [stillCounts] of one that waits, whether what was answered then is still so. It throws where the
   *   message was taken out: whoever wrote it hears that, and only what they send after that goes in. Without it, only its
   *   computer has the queue, and is asked
   * @returns {Promise<T & { repeated: boolean }>} of one that was brought before what was answered then, without its going there again
   */
  async function pass(id, send, stillCounts) {
    const first = going.get(id)
    if (first) return { ...await first, repeated: true }
    const before = known.get(id)
    if (before && (!before.queued || holds(id, before.queued, stillCounts))) return { ...before, repeated: true }
    const sending = send()
    going.set(id, sending)
    try {
      const answer = await sending
      note(id, answer.queued && !stillCounts ? null : answer)
      return answer
    } catch (error) {
      if (UNSURE.includes(error.code)) note(id, null)
      throw error
    } finally {
      going.delete(id)
    }
  }

  function holds(id, queued, stillCounts) {
    try {
      return Boolean(stillCounts?.(queued))
    } catch (error) {
      known.delete(id)
      throw error
    }
  }

  /**
   * Whether bringing it once more is sure not to put it in twice, for whoever could not do so for a long time.
   * @param {number} since for how many milliseconds its author's program has been trying: their clock may be another one
   */
  function isKnown(id, since) {
    return going.has(id) || (known.has(id) ? known.get(id) !== null : now() - since > knowsSince)
  }

  /** Whether it is in its session, as far as it is known here. Of one that waits to get in, that is not. */
  function hasArrived(id) {
    const answer = known.get(id)
    return Boolean(answer) && !answer.queued
  }

  function note(id, answer) {
    known.delete(id)
    known.set(id, answer)
    if (known.size <= REMEMBERED) return
    known.delete(known.keys().next().value)
    knowsSince = now()
  }
}
