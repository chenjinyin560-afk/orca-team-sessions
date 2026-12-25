/**
 * That Claude Code did not get through to its model and tries again by itself. In a chat of Orca's it notes every try in the file of the
 * session, from the first second on, and goes on so for three minutes and more before it says there that it got no answer. In a terminal it
 * only shows it on the screen (2.1.358, 2026-12-24). It is nothing that was said, so no item is made of it.
 */
import { withoutAccount } from './no-answer.mjs'

/**
 * `text`: what is in the way, in the words of the program. `at`: when it noted that. `retry`: which try was next, how many there are at most, and
 * when that was to be. Fit for `previewOf`; whoever does not know of `retry` reads that there is no answer, and why.
 * @typedef {{ from: 'agent', text: string, failed: true, at: number, retry: { nth: number, most: number, until: number } }} Retrying
 */

/** @param {any} record of the file of one of Claude's sessions @returns {Retrying | null} null for every other record, and where it does not tell why */
export function retryIn({ type, subtype, timestamp, isSidechain, error, retryInMs, retryAttempt, maxRetries }) {
  if (type !== 'system' || subtype !== 'api_error' || isSidechain) return null
  const [at, text] = [Date.parse(timestamp), [error?.formatted, error?.message].find((one) => typeof one === 'string' && one.trim())]
  if (!text || Number.isNaN(at)) return null
  return { from: 'agent', text: withoutAccount(text), failed: true, at, retry: { nth: Number(retryAttempt) || 1, most: Number(maxRetries) || 0, until: at + (Number(retryInMs) || 0) } }
}

/** The same of the end of a file: nothing once something was said or done after it. @param {any[]} records the oldest first */
export function retryAtEnd(records) {
  const last = records.findLast((record) => ((record.type === 'user' || record.type === 'assistant') && !record.isSidechain) || retryIn(record))
  return last ? retryIn(last) : null
}
