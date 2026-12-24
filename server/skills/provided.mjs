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
 * the place of one that still waits. The answer is its id, or null when the team has just that already, or an
 * administrator gave just that back. It throws an
 * `Error` with words for a person when it can be no such skill.
 *
 *   provided.release({ key, name, title, files, note })
 *
 * is there at once: for what comes with the server itself, as whoever put this server there is who decides about the
 * team. What was out once is not brought out again: an administrator may have gone back to an older one.
 *
 * `current(key)`: `{ version, at, note, fingerprint, files }`, or null. `history(key)`: `[{ version, at, note, by }]`, the
 * newest first. `figures(key, (version) => '查了 41 次，找到 33 次')`: what stands under each of its versions; '' for nothing.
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
    figures: (key, tell) => void figures.set(key, tell)
  }

  /** @param {Provided & { why: string }} offered @returns {string | null} */
  function offer({ key, name, title, files, note = '', why }) {
    const content = wordsAlone({ name, files, note })
    const now = skills.keyed(key)
    if (now?.state === 'shared' && now.fingerprint === content.fingerprint) return null
    const last = skills.lastOffered(key)
    // It waits still; or an administrator said no to just that, and does not want to be asked again.
    if (last?.fingerprint === content.fingerprint && last.state !== 'gone') return last.state === 'open' ? last.id : null
    if (last?.state === 'open') suggestions.drop(last.id)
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
