/**
 * The skills that the team provides itself: 团队助手 and 团队知识. Everybody has them, for all their agents and on all their
 * computers, and a new version goes there by itself (src/skills/needed.ts); so they are words alone, and never a program.
 * Apart from who writes them they are skills of the team like any other.
 *
 * For the part that writes one; `key` is its own name for it, always the same:
 *
 *   provided.bringOut({ key, name, title, files: [{ path: 'SKILL.md', text }], note }, user)
 *
 * is there at once, in the name of the administrator who has decided about what it is made from: they have seen it there, and
 * are not asked again here. `note`: what is different in it, for everybody. Where the team has just that already, nothing is
 * done. It throws an `Error` with words for a person when it can be no such skill; and what it is a part of (`together` of the
 * store) is not done either then.
 *
 *   provided.blackOut(key, (text) => text, user)
 *
 * takes words out that should never have got in: what is out now is followed at once by a version without them, in the name
 * of the administrator who wants that, and nobody reads them any more in the older ones.
 *
 *   provided.release({ key, name, title, files, note })
 *
 * is there at once: for what comes with the server itself, as whoever put this server there is who decides about the
 * team. What was out once is not brought out again: an administrator may have gone back to an older one.
 *
 * `current(key)`: `{ version, at, note, fingerprint, files }`, or null. `history(key)`: `[{ version, at, note, by }]`, the
 * newest first. `figures(key, (version) => '查了 41 次，找到 33 次')`: what stands under each of its versions; '' for nothing.
 * `goesWith(key, () => '…')`: it goes back to an older version together with something else, and not here; in these words
 * whoever wants that is told where. '' while that is not so.
 */
import { textOf } from '../../host/skills/package.mjs'
import { wordsAlone } from './rules.mjs'

/** @typedef {{ key: string, name: string, title: string, files: { path: string, text: string }[], note?: string }} Provided */

const asTexts = (files) => files.map(({ path, data }) => ({ path, text: textOf(data) ?? '' }))

/**
 * @param {{ skills: import('./store.mjs').SkillStore, changed: () => void,
 *   publish: Parameters<typeof import('./suggestions.mjs').createSuggestions>[0]['publish'] }} server
 */
export function createProvided({ skills, publish, changed }) {
  const [figures, tied] = [new Map(), new Map()]
  return {
    bringOut, blackOut, release, current, history, figuresOf: (key, version) => figures.get(key)?.(version) ?? '', whyNotBack: (key) => tied.get(key)?.() ?? '',
    /** @param {string} key @param {(version: number) => string} tell */
    figures: (key, tell) => void figures.set(key, tell),
    /** @param {string} key @param {() => string} tell */
    goesWith: (key, tell) => void tied.set(key, tell)
  }

  /** @param {Provided} made @param {{ id: string } | null} user */
  function bringOut({ key, name, title, files, note = '' }, user) {
    const content = wordsAlone({ name, files, note })
    const now = skills.keyed(key)
    if (now?.state === 'shared' && now.fingerprint === content.fingerprint) return
    publish({ ...content, more: { ...content.more, title } }, { byId: null, publisherId: user?.id ?? null, key })
  }

  /** @param {string} key @param {(text: string) => string} clean @param {{ id: string }} user */
  function blackOut(key, clean, user) {
    const found = skills.keyed(key)
    if (!found) return
    const cleaned = ({ version, note }) => {
      const files = asTexts(skills.filesOf(found.id, version))
      const now = files.map(({ path, text }) => ({ path, text: clean(text) }))
      return clean(note) !== note || now.some(({ text }, nth) => text !== files[nth].text) ? wordsAlone({ name: found.name, files: now, note: clean(note) }) : null
    }
    const now = cleaned(found)
    if (now && found.state === 'shared') publish({ ...now, note: '涂掉了不该写的几个字', more: { ...now.more, title: found.title } }, { byId: null, publisherId: user.id, key })
    for (const one of skills.versionsOf(found.id).slice(found.state === 'shared' ? 1 : 0)) {
      const content = cleaned(one)
      if (content) skills.rewrite(found.id, one.version, content)
    }
    changed()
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
    return { version, at, note, fingerprint, files: asTexts(skills.filesOf(id, version)) }
  }

  function history(key) {
    const found = skills.keyed(key)
    return found ? skills.versionsOf(found.id).map(({ version, at, note, publisher }) => ({ version, at, note, by: publisher })) : []
  }
}
