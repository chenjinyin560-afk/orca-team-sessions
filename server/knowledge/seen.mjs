/** What somebody has had before them, in a few letters: only what is still like that goes out when they press. */
import { createHash } from 'node:crypto'
import { Refusal } from '../http.mjs'

export const markOf = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24)

/** @param {boolean} isSame */
export function requireSame(isSame) {
  if (!isSame) throw new Refusal(409, 'changed', '刚有新的改动，再看一眼')
}
