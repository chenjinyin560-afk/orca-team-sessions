/**
 * The entries that hold now, and every version of them there ever was. An entry says when it is for, what to do, and how one
 * sees that it worked: what cannot say all three is not kept. Whatever changes them makes a new version, however soon after
 * the one before: agents find it from that moment on, and it has to be there to go back to. What is taken in one press is one version.
 */
import { signsIn, withoutTags } from '../../host/knowledge/text.mjs'
import { now } from '../clock.mjs'
import { readable, Refusal } from '../http.mjs'
import { whyNotSafe } from './safe.mjs'

/** For how long what was done can be taken back with one press. */
const UNDO_FOR = 10 * 60_000
const MOST = { when: 160, do: 800, good: 240 }
const NAMES = { when: '什么时候', do: '照这个做', good: '怎样算成了' }

/**
 * `on`: agents find it. `weak`: an administrator has taken it out until it is looked into.
 * `cured`: what it was about does not happen any more. `no`: taken out.
 * @typedef {'on' | 'weak' | 'cured' | 'no'} State
 * @typedef {{ sessionId: string | null, seq: number, quote: string }} Place
 * @typedef {{
 *   id: number, state: State, kind: string, when: string, do: string, good: string, repository: string, signs: string[], said: string[], sure: string | null, why: string, places: Place[],
 *   origin: 'hand' | 'chat' | 'night', by: string, at: number, wrong: { by: string | null, why: string, at: number } | null, cured: { by: string, at: number } | null
 * }} Entry `by`, `at`: who took it over as it is now, and when
 */

/** @param {import('./tables.mjs').Tables} tables */
export function createEntries(tables) {
  /** @type {Map<string, { userId: string, at: number, take: () => void }>} */
  const undos = new Map()
  let version = null // of what is being changed just now
  /** What goes with the entries, in the same step. @type {(user: { id: string }, said: string) => void} */
  let follow = () => {}

  /** @returns {Entry[]} all but those that were taken out */
  function all() {
    return tables.all(`SELECT id, state, json FROM knowledge_entries WHERE state != 'no' ORDER BY id DESC`).map(asEntry)
  }

  /** Those that agents find. */
  function inUse() {
    return tables.all(`SELECT id, state, json FROM knowledge_entries WHERE state = 'on'`).map(asEntry)
  }

  /** @returns {Entry} also one that was taken out */
  function one(id) {
    const row = tables.get('SELECT id, state, json FROM knowledge_entries WHERE id = ?', Number(id) || 0)
    if (!row) throw new Refusal(404, 'not_found', '没有这一条')
    return asEntry(row)
  }

  // ----- changing: only within `change` -----

  /** @param {Omit<Entry, 'id'>} entry @returns {number} */
  function add({ state, ...about }) {
    const json = JSON.stringify(about)
    const id = Number(tables.run('INSERT INTO knowledge_entries (state, json) VALUES (?, ?)', state, json).lastInsertRowid)
    note(id, state, json)
    return id
  }

  /** @param {Entry} entry */
  function put({ id, state, ...about }) {
    const json = JSON.stringify(about)
    tables.run('UPDATE knowledge_entries SET state = ?, json = ? WHERE id = ?', state, json, id)
    note(id, state, json)
  }

  function note(id, state, json) {
    tables.run('INSERT INTO knowledge_history (version, entry_id, state, json) VALUES (?, ?, ?, ?)', version, id, state, json)
  }

  /**
   * Does something with the entries, all of it or nothing, as a version of its own.
   * @param {{ id: string }} user
   * @param {{ taken?: number, words?: string, said?: string }} how `taken`: so many of what was found at night. `words`: what else was done. `said`: what is different in the words of the skill that goes with them
   * @template T @param {() => T} work @returns {T}
   */
  function change(user, { taken = 0, words = '', said = '' }, work) {
    if (version !== null) return work() // a part of something larger
    return tables.together(() => {
      version = Number(tables.run('INSERT INTO knowledge_versions (at, user_id, taken, words) VALUES (?, ?, ?, ?)', now(), user.id, taken, words || `发布了 ${taken} 处`).lastInsertRowid)
      try {
        const done = work()
        follow(user, said)
        return done
      } finally {
        version = null
      }
    })
  }

  // ----- two at a time -----

  /** Which writing of each entry is the last: whoever changes one says which they had before them. @returns {Map<number, number>} */
  const revs = () => new Map(tables.all('SELECT entry_id AS id, max(id) AS rev FROM knowledge_history GROUP BY entry_id').map(({ id, rev }) => [id, rev]))

  /** Nobody writes over what somebody else has written since they looked. @param {number[]} ids @param {Record<number, number> | undefined} seen by whoever says nothing, nothing is compared */
  function requireAsSeen(ids, seen) {
    if (!seen) return
    const now = revs()
    if (ids.some((id) => Number(seen[id]) !== now.get(id))) throw new Refusal(409, 'changed', '你看的这会儿，别人改了这一条。先看看现在写的是什么，再决定')
  }

  /** An entry as it was written then, by the number of that writing; null where nobody can read any more what it said. @returns {Entry | null} */
  function asOf(id, rev) {
    const row = tables.get('SELECT state, json FROM knowledge_history WHERE id = ? AND entry_id = ?', Number(rev) || 0, id)
    const then = row && asEntry({ id, ...row })
    return then && !then.black ? then : null
  }

  /** The way back for entries that were just changed; it does not take what somebody else has made of them since. @param {Entry[]} before */
  function takingBack(before) {
    const [now, ids] = [revs(), before.map(({ id }) => id)]
    const made = Object.fromEntries(ids.map((id) => [id, now.get(id)]))
    return () => {
      requireAsSeen(ids, made)
      for (const entry of before) if (JSON.stringify(one(entry.id)) !== JSON.stringify(entry)) put(entry)
    }
  }

  // ----- versions -----

  /** Its number: of the one that is being made, while something is changed. */
  const latest = () => tables.get('SELECT coalesce(max(id), 0) AS id FROM knowledge_versions').id

  /** The newest first. */
  function versions() {
    return tables.all('SELECT v.id, v.at, v.user_id AS userId, u.name, v.words FROM knowledge_versions v JOIN users u ON u.id = v.user_id ORDER BY v.id DESC LIMIT 100')
  }

  /** The entries are again what they were in that version, as a new one: what came since is not lost either. @param {() => void} also what goes back with them, in the same step */
  function goBack(user, wanted, also) {
    if (!tables.get('SELECT 1 FROM knowledge_versions WHERE id = ?', wanted)) throw new Refusal(404, 'not_found', '没有这一版')
    const then = new Map(tables.all('SELECT entry_id AS id, state, json FROM knowledge_history WHERE id IN (SELECT max(id) FROM knowledge_history WHERE version <= ? GROUP BY entry_id)', wanted).map((row) => [row.id, asEntry(row)]))
    const before = tables.all('SELECT id, state, json FROM knowledge_entries').map(asEntry)
    change(user, { words: `回到第 ${wanted} 版` }, () => {
      for (const entry of before) {
        const as = then.get(entry.id)
        // One that did not exist then, or of which nobody can read any more what it said.
        const now = as && !as.black ? as : { ...entry, state: 'no' }
        if (JSON.stringify(now) !== JSON.stringify(entry)) put(now)
      }
      also()
    })
    return before
  }

  /** What became of one entry, the newest first. Nothing in it is ever changed; only its words can be blacked out (`black-out.mjs`). */
  function history(id) {
    return tables.all(`SELECT h.id, h.version, h.state, h.json, v.at, v.user_id AS userId, u.name, v.words FROM knowledge_history h JOIN knowledge_versions v ON v.id = h.version JOIN users u ON u.id = v.user_id
      WHERE h.entry_id = ? ORDER BY h.id DESC LIMIT 50`, id).map(({ json, ...row }) => {
      const { when, do: act, good, black = null } = JSON.parse(json)
      return { ...row, when, do: act, good, black }
    })
  }

  // ----- taking back -----

  /** What was just done can be taken back by whoever did it, for a while. @param {() => void} take @returns {string} by which it is asked for */
  function undoable(user, take) {
    for (const [key, { at }] of undos) if (now() - at > UNDO_FOR) undos.delete(key)
    const key = `${now()}-${undos.size}-${Math.random().toString(36).slice(2)}`
    undos.set(key, { userId: user.id, at: now(), take })
    return key
  }

  function undo(user, key) {
    const one = undos.get(key)
    if (one?.userId !== user.id || now() - one.at > UNDO_FOR) throw new Refusal(410, 'gone', '撤不回来了：过了 10 分钟，或者团队服务器重启过。可以在“以前的版本”里回到之前那一版')
    undos.delete(key)
    change(user, { words: '撤销了刚才那一下' }, one.take)
  }

  return { all, one, inUse, add, put, change, versions, goBack, undoable, undo, forgetUndos: () => undos.clear(), goesWith: (other) => void (follow = other), latest, revs, asOf, requireAsSeen, takingBack, history }
}

/** @returns {Entry} */
const asEntry = ({ id, state, json }) => ({ id, state, ...JSON.parse(json) })

/**
 * The three fields as somebody wrote them, fit to be kept.
 * @param {{ when: unknown, do: unknown, good: unknown, repository?: unknown, kind?: unknown, signs?: unknown, said?: unknown }} given
 * @param {{ byAgent: boolean, kinds: string[] }} how `kinds`: those that the team's standard has now
 */
export function fieldsFrom(given, { byAgent, kinds }) {
  const fields = Object.fromEntries(Object.entries(MOST).map(([name, most]) => {
    const words = withoutTags(readable(given[name]))
    if (!words) throw new Refusal(400, 'bad_input', `“${NAMES[name]}”还没写。三样都说得出，才留下来`)
    if (words.length > most) throw new Refusal(400, 'bad_input', `“${NAMES[name]}”太长了，最多 ${most} 个字`)
    return [name, words]
  }))
  const [signs, said] = [given.signs, given.said].map((list) => (Array.isArray(list) ? list.map((one) => withoutTags(readable(one)).slice(0, 200)).filter(Boolean).slice(0, 5) : []))
  const why = whyNotSafe([...Object.values(fields), ...signs, ...said], { byAgent })
  if (why) throw new Refusal(422, 'not_safe', why)
  return {
    ...fields, repository: readable(given.repository).slice(0, 300), kind: kinds.includes(given.kind) ? given.kind : kinds[0] ?? '',
    signs: [...new Set([...signs, ...signsIn(fields.when)])], said
  }
}
