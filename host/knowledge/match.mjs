/**
 * Which entry fits what has just happened in a session: an error that a command gave, or what the person said. Both are
 * looked for on this computer alone, in the copy of the entries that it keeps. One entry at most, and rather none than a
 * wrong one: what does not fit costs the agent more than it helps.
 */
import { plain } from './text.mjs'

/** Of the output of a command, its end counts for most: a build writes for minutes, and fails in the last lines. */
const MOST_OUTPUT = 60_000
/** Of a long prompt, as with a log pasted into it, what is wanted stands at its beginning or at its end. */
const [LONG_PROMPT, EDGE] = [1_600, 700]
const MOST_CLAUSE = 160
/** How much of a phrase has to be there, and how many of its terms at least. */
const [LEAST_PART, LEAST_TERMS] = [0.8, 3]
/** “先不更新服务器” is no reason to say how it is updated. */
const NOT_NOW = /(?:不要|不用|不需要|先不|暂时不|暂不|别再|^别)/
/** What stands around the matter in a “什么时候”, and says nothing about it. */
const AROUND = /^(?:要|想|当|在|看到|有人说|需要|准备)+|(?:的时候|之前|以前|以后|之后|时|了|的话)+$/g

/**
 * @typedef {{ id: number, kind: string, when: string, do: string, good: string, repository: string, signs: string[], said: string[], rank: number, note?: string }} Entry
 *   `signs`: what the error says, word for word. `said`: how a person would ask for it, in a few words. `repository`: '' for the whole team
 */

/**
 * The entry whose error this is: the one with the longest sign, as that says most.
 * @param {Entry[]} entries @param {string} output what the command that failed wrote
 */
export function matchError(entries, output) {
  const said = plain(output.length > MOST_OUTPUT ? `${output.slice(0, 4_000)}\n${output.slice(-MOST_OUTPUT)}` : output)
  let best = null
  for (const entry of entries) {
    for (const sign of entry.signs) {
      const sought = plain(sign)
      if (sought && said.includes(sought) && sought.length > (best?.length ?? 0)) best = { entry, length: sought.length }
    }
  }
  return best?.entry ?? null
}

/** The words of a text that are no Chinese, and every two Chinese signs that stand beside each other. */
function termsOf(text) {
  const terms = new Set()
  for (const [word] of plain(text).matchAll(/[a-z0-9][a-z0-9_.-]+|[\u3400-\u9fff]+/g)) {
    if (/^[a-z0-9]/.test(word)) terms.add(word)
    else for (let at = 0; at + 1 < word.length; at++) terms.add(word.slice(at, at + 2))
  }
  return terms
}

/** The phrases that an entry can be asked for with. */
const phrasesOf = (entry) => [...entry.said, entry.when.replace(AROUND, '')].map(termsOf).filter((terms) => terms.size >= LEAST_TERMS)

/** The clauses of a prompt, as far as they ask for something. Each is looked at by itself: words from all over a page fit anything. */
function clausesOf(prompt) {
  const read = prompt.length > LONG_PROMPT ? `${prompt.slice(0, EDGE)}\n${prompt.slice(-EDGE)}` : prompt
  return read.split(/[\n。！？!?；;，,]+/).map((clause) => clause.trim().slice(0, MOST_CLAUSE)).filter((clause) => clause && !NOT_NOW.test(clause))
}

/**
 * The entry for what the person wants to do now. A term that many entries have says little, one that a single entry has
 * says a lot. Where two entries fit as well as each other, neither is given.
 * @param {Entry[]} entries @param {string} prompt
 */
export function matchWords(entries, prompt) {
  const text = prompt.trim()
  if (text === '' || /^[/!#]/.test(text)) return null // a command of the agent's own
  const pasted = matchError(entries, text)
  if (pasted) return pasted
  const phrases = entries.flatMap((entry) => phrasesOf(entry).map((terms) => ({ entry, terms })))
  const having = new Map()
  for (const { entry, terms } of phrases) for (const term of terms) having.set(term, (having.get(term) ?? new Set()).add(entry.id))
  const weight = (term) => Math.log(1 + entries.length / having.get(term).size)
  const best = new Map()
  for (const clause of clausesOf(text)) {
    const here = termsOf(clause)
    for (const { entry, terms } of phrases) {
      const there = [...terms].filter((term) => here.has(term))
      if (there.length < LEAST_TERMS) continue
      const [found, all] = [there, [...terms]].map((some) => some.reduce((sum, term) => sum + weight(term), 0))
      if (found / all >= LEAST_PART) best.set(entry, Math.max(best.get(entry) ?? 0, found))
    }
  }
  const [first, second] = [...best].sort(([, one], [, other]) => other - one)
  return first && (!second || first[1] > second[1] * 1.05) ? first[0] : null
}
