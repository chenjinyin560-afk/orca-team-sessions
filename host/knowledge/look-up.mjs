/** Looking something up in the entries: on the team server, and on a computer in the copy from before while the server cannot be reached. */
import { matchError, matchWords } from './match.mjs'
import { plain } from './text.mjs'

const MOST_FOUND = 8

/** @param {import('./match.mjs').Entry[]} entries @param {string} repository @returns those for a repository, the most useful first; then those for all of them, and then those of others */
export function entriesFor(entries, repository) {
  const nearness = (entry) => (entry.repository === repository && repository !== '' ? 0 : entry.repository === '' ? 1 : 2)
  return [...entries].sort((one, other) => nearness(one) - nearness(other) || other.rank - one.rank || other.id - one.id)
}

/**
 * What is known about an error, or about something to be done. The entry that is about this very error comes first, then those in which
 * all of the words stand; only where there is neither, one that is about the same by its sense.
 * @param {import('./match.mjs').Entry[]} entries as `entriesFor` puts them @param {string} words
 */
export function lookUp(entries, words) {
  const sought = plain(words).split(' ').filter(Boolean)
  if (sought.length === 0) return []
  const same = matchError(entries, words)
  const others = entries.filter((entry) => entry.id !== same?.id && sought.every((word) => plain([entry.when, entry.do, entry.good, ...entry.signs, ...entry.said].join(' ')).includes(word)))
  const near = same || others.length > 0 ? null : matchWords(entries, words)
  return [same, near, ...others].filter(Boolean).slice(0, MOST_FOUND)
}
