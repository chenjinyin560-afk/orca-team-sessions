/** What the list of sessions shows about each, so that nobody has to open one to see what it is at. */
import { readablePaths } from '../host/clean.mjs'
import { doingIn } from '../host/doing.mjs'
import { lastModel, lastSaid, previewOf } from '../host/gist.mjs'

/**
 * @param {object[]} items the conversation as people can read it, or the newest part of it; oldest first
 * @param {{ currentFrom: number, messages?: number, before?: object | null }} rest `currentFrom` is where what the
 *   agent still has in mind starts. For a part: how many items there are in all, and the gist until now, as an agent
 *   can work for longer than `items` reach back without saying a word. `behind`: by how much the clock of the computer
 *   that brought this is behind the one here; what the server makes anew by itself goes by what it knew
 */
export function gistOf(items, { currentFrom, messages = items.length, before = null, behind = before?.behind ?? 0 }) {
  const older = messages > items.length ? before : null
  return {
    preview: previewOf(lastSaid(items), readablePaths) ?? older?.preview ?? null,
    model: lastModel(items) || (older?.model ?? ''),
    messages,
    doing: doingIn(items.slice(currentFrom), behind),
    behind
  }
}
