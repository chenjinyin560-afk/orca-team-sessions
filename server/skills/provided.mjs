/**
 * The skills that the team provides itself: 团队助手 and 团队知识. Everybody has them, for all their agents and on all their
 * computers, and a new version goes there by itself (src/skills/needed.ts); so they are words alone, and never a program.
 * Apart from who writes them they are skills of the team like any other.
 *
 * For the part that writes one; `key` is its own name for it, always the same:
 *
 *   provided.offer({ key, name, title, files: [{ path: 'SKILL.md', text }], note, why })
 *
 * waits for an administrator. `note`: what is different in it, for everybody; `why`: what it goes by, for them. It takes
 * the place of one that still waits. The answer is its id, or null when the team has just that already. It throws an
 * `Error` with words for a person when it can be no such skill.
 *
 *   provided.release({ key, name, title, files, note })
 *
 * is there at once: for what comes with the server itself, as whoever put this server there is who decides about the
 * team. What was out once is not brought out again: an administrator may have gone back to an older one.
 *
 * `current(key)`: `{ version, at, note, fingerprint, files }`, or null. `history(key)`: `[{ version, at, note, by }]`, the
 * newest first. `whenSettled(listener)`: `{ key, id, state: 'published' | 'returned', version, by, why }`.
 * `figures(key, (version) => '查了 41 次，找到 33 次')`: what stands under each of its versions; '' for nothing.
 */
import { textOf } from '../../host/skills/package.mjs'
import { wordsAlone } from './rules.mjs'

/** @typedef {{ key: string, name: string, title: string, files: { path: string, text: string }[], note?: string }} Provided */

/**
 * @param {{ skills: import('./store.mjs').SkillStore, suggestions: ReturnType<typeof import('./suggestions.mjs').createSuggestions>, changed: () => void,
 *   publish: Parameters<typeof import('./suggestions.mjs').createSuggestions>[0]['publish'] }} server
 */
export function createProvided({ skills, suggestions, publish, changed }) {
  const figures = new Map()
  return {
    offer, release, current, history, figuresOf: (key, version) => figures.get(key)?.(version) ?? '',
    /** @param {string} key @param {(version: number) => string} tell */
    figures: (key, tell) => void figures.set(key, tell),
    /** @param {(settled: { key: string, id: string, state: 'published' | 'returned', version?: number, by: { id: string, name: string }, why: string }) => void} listener */
    whenSettled: (listener) => suggestions.whenSettled(({ key, id, state, version, by, why }) => {
      if (key !== null) listener({ key, id, state, version, by, why })
    })
  }

  /** @param {Provided & { why: string }} offered @returns {string | null} */
  function offer({ key, name, title, files, note = '', why }) {
    const content = wordsAlone({ name, files, note })
    const now = skills.keyed(key)
    if (now?.state === 'shared' && now.fingerprint === content.fingerprint) return null
    const before = skills.openSuggestions().filter((one) => one.key === key)
    const same = before.find(({ fingerprint }) => fingerprint === content.fingerprint)
    if (same) return same.id
    for (const { id } of before) suggestions.drop(id)
    return suggestions.put(content, { byId: null, key, why, title })
  }

  /** @param {Provided} released */
  function release({ key, name, title, files, note = '随团队服务器更新' }) {
    const content = wordsAlone({ name, files, note })
    const known = skills.keyed(key)
    if (known && skills.versionsOf(known.id).some(({ fingerprint }) => fingerprint === content.fingerprint)) return
    publish({ ...content, more: { ...content.more, title } }, { byId: null, publisherId: null, key })
    changed()
  }

  function current(key) {
    const found = skills.keyed(key)
    if (found?.state !== 'shared') return null
    const { id, version, at, note, fingerprint } = found
    return { version, at, note, fingerprint, files: skills.filesOf(id, version).map(({ path, data }) => ({ path, text: textOf(data) ?? '' })) }
  }

  function history(key) {
    const found = skills.keyed(key)
    return found ? skills.versionsOf(found.id).map(({ version, at, note, publisher }) => ({ version, at, note, by: publisher })) : []
  }
}
