/**
 * Skills that no person wrote: another part of the server found in sessions, or in a piece of knowledge, what could be
 * one, and proposes it here. It waits for an administrator, like whatever anybody suggests (suggestions.mjs), who changes
 * it where need be and publishes it; or gives it back, and then the same is not proposed again.
 *
 * For the part that proposes:
 *
 *   const id = proposed.propose({
 *     name: 'release-check',                                  // as a skill is called: letters, digits, hyphens
 *     files: [{ path: 'SKILL.md', text: '---\nname: …' }],    // words alone, no programs; SKILL.md with `description` in its head
 *     from: { sessions: ['<id on the server>', …], knowledge: '<id>' },   // where it is from; either may be left out
 *     why: '两个人、隔了 9 天各做成一次，每次都是这五步'        // one sentence, for whoever reads it
 *   })
 *
 * `id` is null where the same was proposed before and is not wanted; where it still waits, that is the answer. It throws
 * an `Error` with words for a person when it can be no skill, and keeps nothing then. `proposed.whenSettled(listener)`
 * tells what became of each: `{ id, from, state: 'shared', by, skillId }` or `{ id, from, state: 'dropped', by, why }`.
 * `proposed.takeBack(id)`: it is not proposed any longer, as what it is from is gone.
 */
import { text } from '../http.mjs'
import { wordsAlone } from './rules.mjs'

const MOST_WAITING = 50

/**
 * @typedef {{ name: string, files: { path: string, text: string }[], from?: { sessions?: string[], knowledge?: string | null }, why: string }} Proposal
 * @typedef {{ id: string, from: { sessions: string[], knowledge: string | null }, state: 'shared' | 'dropped', by: { id: string, name: string }, skillId?: string, why: string }} Settled
 */

/** @param {{ skills: import('./store.mjs').SkillStore, suggestions: ReturnType<typeof import('./suggestions.mjs').createSuggestions> }} server */
export function createProposed({ skills, suggestions }) {
  return {
    propose, takeBack: suggestions.drop,
    /** @param {(settled: Settled) => void} listener */
    whenSettled: (listener) => suggestions.whenSettled(({ id, from, state, by, skillId, why }) => {
      if (from) listener({ id, from, state: state === 'published' ? 'shared' : 'dropped', by, skillId, why })
    })
  }

  /** @param {Proposal} proposal @returns {string | null} */
  function propose({ name, files, from = {}, why }) {
    const content = wordsAlone({ name, files, note: '从会话里整理的' })
    const known = { sessions: [...new Set(from.sessions ?? [])], knowledge: from.knowledge ?? null }
    const before = skills.suggestionLike(content.fingerprint, known.knowledge)
    if (before && before.state !== 'gone') return before.state === 'returned' ? null : before.id
    if (skills.openSuggestions().filter((one) => one.from).length >= MOST_WAITING) throw new Error('待看的技能太多了，先看完前面的')
    return suggestions.put(content, { byId: null, why: text(why, 'why'), more: { from: known } })
  }
}
