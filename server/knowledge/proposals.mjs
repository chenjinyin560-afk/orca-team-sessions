/**
 * What would be other than it is: something new, an entry that says something else, several that become one, one that is of no
 * use any more. The agents that go through the sessions propose it, and members do. Each stands by itself, with its reason and
 * with the places in the sessions. An administrator takes it or not; what is taken holds from then on, and is a new version. Whoever
 * proposed it hears what became of it.
 *
 * What somebody had their own agent write down in a chat waits for that person alone (`own`), until they have looked at it.
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { fieldsFrom } from './entries.mjs'

const DAY = 86_400_000
/** What was found at night and nobody has looked at for so long is not shown any more. The agent hears of it, and finds it again if it comes up again. */
const WAITS_FOR = 7 * DAY
const DEEDS = { new: '新的', change: '改了', merge: '合并了', out: '去掉了' }
const [MOST_WHY, MOST_OPEN] = [200, 20]

/**
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   sources: ReturnType<typeof import('./sources.mjs').createSources>, standards: ReturnType<typeof import('./standards.mjs').createStandards>, notify: (userId: string, note: object) => void }} parts
 */
export function createProposals({ tables, store, entries, sources, standards, notify }) {

  const asProposal = ({ json, ...row }) => ({ ...row, ...JSON.parse(json) })
  const COLUMNS = 'id, run_id AS runId, state, owner_id AS ownerId, at, settled_by AS settledBy, settled_at AS settledAt, json'

  /**
   * What an agent found, already looked through by `form.mjs`; each with `revs`, the entries as it had read them. What was found the time before and nobody has looked at makes room.
   * @returns {number[]} their ids, in the same order
   */
  function add(runId, changes) {
    tables.run(`UPDATE knowledge_proposals SET state = 'late', settled_at = ? WHERE state = 'open' AND run_id IS NOT NULL AND at < ?`, now(), now() - WAITS_FOR)
    return changes.map((change) => {
      // The same, or about the same entry, as one that still waits: the newer one knows more. What a person proposed is not the agent's to put away.
      for (const old of waiting('open')) if (old.runId !== null && isSame(old, change)) settle(old, 'late', null)
      return insert(runId, 'open', null, change)
    })
  }

  const isSame = (one, other) => (one.what === 'new' && other.what === 'new' ? one.when === other.when : one.entries.some((id) => other.entries.includes(id)))
  const insert = (runId, state, ownerId, change) => Number(tables.run('INSERT INTO knowledge_proposals (run_id, state, owner_id, at, json) VALUES (?, ?, ?, ?, ?)', runId, state, ownerId, now(), JSON.stringify(change)).lastInsertRowid)
  const waiting = (state) => tables.all(`SELECT ${COLUMNS} FROM knowledge_proposals WHERE state = ? ORDER BY id`, state).map(asProposal)
  /** Whether it still can be looked up: what came out of sessions that were deleted since, or are shared no longer, goes with them. */
  const isStanding = ({ ownerId, places }) => ownerId !== null || places.length === 0 || places.some(({ sessionId }) => sources.mayRead(sessionId))

  /** What a member would have: for the administrators to decide. @param {{ what: 'new' | 'change' | 'out', entries: number[] }} change with the fields of an entry, and `why` */
  function propose(user, change) {
    if (waiting('open').filter(({ ownerId }) => ownerId === user.id).length >= MOST_OPEN) throw new Refusal(429, 'too_many', `你提的已经有 ${MOST_OPEN} 处在等管理员看，等他们看过再提`)
    const now = entries.revs()
    insert(null, 'open', user.id, { sure: null, why: '', places: [], ...change, revs: Object.fromEntries(change.entries.map((id) => [id, now.get(id)])) })
    const [first] = change.entries
    const about = change.when ?? entries.one(first).when
    for (const { id } of store.listUsers().filter(({ isAdmin }) => isAdmin)) notify(id, { key: `knowledge asked ${user.id} ${about.slice(0, 40)}`, kind: 'asked', by: user.id, text: `提了一处知识，等你看：${about.slice(0, 40)}` })
  }

  /** Somebody said “把这次记下来”, and their agent has written it: they look at it before anybody else does. */
  function addOwn(user, fields, sessionId) {
    if (waiting('own').filter(({ ownerId }) => ownerId === user.id).length >= MOST_OPEN) throw new Refusal(429, 'too_many', '等他看的已经太多了。请他先到“团队会话 → 知识”里看过，再记新的')
    insert(null, 'own', user.id, { what: 'new', entries: [], ...fields, sure: null, why: '', places: sessionId ? [{ sessionId, seq: 0, quote: '', ownerId: user.id }] : [] })
  }

  /** They have looked, and it goes to the administrators, or holds at once where they are one. @param {any} [edited] the fields, where they changed a word first */
  function passOn(user, id, edited) {
    const own = mine(user, id)
    if (user.isAdmin) return take(user, id, edited)
    propose(user, { what: 'new', entries: [], ...asFields(own, edited), places: own.places })
    tables.run('DELETE FROM knowledge_proposals WHERE id = ?', own.id)
    return { undo: null }
  }

  /** All that waits: for everybody to see. One's own that nobody else has seen comes first. `isOutdated`: somebody has changed the entry since. */
  function list(user) {
    const now = entries.revs()
    return [...waiting('own').filter(({ ownerId }) => ownerId === user.id), ...waiting('open').filter(isStanding)]
      .map((one) => ({ ...one, isOutdated: one.entries.some((id) => one.revs?.[id] !== undefined && one.revs[id] !== now.get(id)) }))
  }

  function mine(user, id) {
    const found = waiting('own').find((one) => one.id === id && one.ownerId === user.id)
    if (!found) throw new Refusal(410, 'gone', '这一条已经处理过了')
    return found
  }

  function one(user, id) {
    const found = list(user).find((proposal) => proposal.id === id)
    if (!found) throw new Refusal(410, 'gone', '这一处已经有人处理过了')
    return found
  }

  const settle = ({ id }, state, user, why) => {
    tables.run(`UPDATE knowledge_proposals SET state = ?, settled_by = ?, settled_at = ?, json = json_set(json, '$.leftWhy', ?) WHERE id = ?`, state, user?.id ?? null, state === 'open' ? null : now(), why ?? '', id)
  }

  /** Does it, and says how it is taken back: the entries are again as they were, and the difference waits as before. */
  function apply(user, proposal, words) {
    const before = proposal.entries.map(entries.one)
    const { what, kind, when, do: act, good, repository, signs, said, sure, why, places, ownerId, runId } = proposal
    const as = { kind, when, do: act, good, repository, signs, said, ...words }
    const taken = { ...as, sure, why, places: places.map(({ sessionId, seq, quote }) => ({ sessionId, seq, quote })), by: ownerId ?? user.id, at: now(), wrong: null, cured: null }
    let made = null
    if (what === 'out') entries.put({ ...before[0], ...(proposal.isCured ? { state: 'cured', cured: { by: user.id, at: now() } } : { state: 'no' }) })
    else if (what === 'new') made = entries.add({ state: 'on', origin: runId !== null ? 'night' : places.length > 0 ? 'chat' : 'hand', ...taken })
    else {
      const [first, ...others] = before
      entries.put({ ...first, state: 'on', ...taken })
      for (const other of others) entries.put({ ...other, state: 'no' })
    }
    if (made) tables.run(`UPDATE knowledge_proposals SET json = json_set(json, '$.made', ?) WHERE id = ?`, made, proposal.id)
    settle(proposal, 'taken', user)
    const takeBack = entries.takingBack(made ? [{ ...entries.one(made), state: 'no' }] : before)
    return { id: made ?? proposal.entries[0], back() {
      takeBack()
      settle(proposal, proposal.state, null)
    } }
  }

  const nameOf = ({ when, entries: [first] }) => (when ?? entries.one(first).when).slice(0, 40)
  const tellOwner = ({ ownerId, ...proposal }, user, text, quote = '') => ownerId && ownerId !== user.id && notify(ownerId, { key: `knowledge settled ${proposal.id}`, kind: 'settled', by: user.id, text: `${text}：${nameOf(proposal)}`, quote })

  /** @param {any} [edited] the three fields, where this person has changed a word first @param {Record<number, number>} [seen] the entries that it is about, as this person had them before them */
  function take(user, id, edited, seen) {
    const proposal = one(user, id)
    entries.requireAsSeen(proposal.entries, seen)
    const words = edited ? asFields(proposal, edited) : {}
    const done = entries.change(user, proposal.ownerId ? { words: `收下 ${store.findUser(proposal.ownerId)?.name ?? '同事'} 提的 1 处` } : { taken: 1 }, () => apply(user, proposal, words))
    tellOwner(proposal, user, '收下了你提的一处知识')
    return { entry: proposal.what === 'out' ? null : done.id, undo: entries.undoable(user, done.back) }
  }

  function asFields(proposal, edited) {
    const { when, do: act, good, repository, kind, signs } = fieldsFrom({ ...proposal, ...edited }, { byAgent: false, kinds: standards.kinds() })
    return { when, do: act, good, repository, kind, signs }
  }

  /** @param {unknown} why in one press, or a few words: whoever proposed it reads it, and so does the agent the next time. It can be said a moment after, by whoever did not want it */
  function leave(user, id, why) {
    const words = String(why ?? '').trim().slice(0, MOST_WHY)
    if (words && tables.run(`UPDATE knowledge_proposals SET json = json_set(json, '$.leftWhy', ?) WHERE id = ? AND state = 'left' AND settled_by = ? AND owner_id IS NULL`, words, id, user.id).changes > 0) return { undo: null }
    const proposal = one(user, id)
    if (proposal.state === 'own') return drop(proposal)
    if (proposal.ownerId && proposal.ownerId !== user.id && !words) throw new Refusal(400, 'bad_input', '写一句为什么，提的人看得到')
    settle(proposal, 'left', user, words)
    tellOwner(proposal, user, '没有收你提的一处知识', words)
    return { undo: entries.undoable(user, () => settle(proposal, 'open', null)) }
  }

  /** Of one's own, before anybody else has seen it: it was never there. */
  function drop({ id }) {
    tables.run('DELETE FROM knowledge_proposals WHERE id = ?', id)
    return { undo: null }
  }

  const found = (user) => list(user).filter(({ runId }) => runId !== null)

  /** Of what was found at night. What is about an entry that somebody has changed since the agent read it is not taken along with the others: that wants to be looked at. */
  function takeAll(user) {
    const waits = found(user)
    if (waits.length === 0) throw new Refusal(410, 'gone', '已经都处理过了')
    const all = waits.filter(({ isOutdated }) => !isOutdated)
    if (all.length === 0) throw new Refusal(409, 'changed', '剩下的几处，整理以后又有人改过那一条。一处一处看过再收')
    const backs = entries.change(user, { taken: all.length }, () => all.map((proposal) => apply(user, proposal, {}).back))
    return { count: all.length, left: waits.length - all.length, version: entries.now(), undo: entries.undoable(user, () => backs.toReversed().forEach((back) => back())) }
  }

  function leaveAll(user, why) {
    const all = found(user)
    for (const proposal of all) settle(proposal, 'left', user, String(why ?? '').trim().slice(0, MOST_WHY))
    return { count: all.length, undo: entries.undoable(user, () => all.forEach((proposal) => settle(proposal, 'open', null))) }
  }

  /** Which entry came of one; null while none did. */
  function entryOf(id) {
    return tables.get(`SELECT json_extract(json, '$.made') AS made FROM knowledge_proposals WHERE id = ? AND state = 'taken'`, id)?.made ?? null
  }

  /**
   * What was found and not taken, and what was taken and then said to be wrong, for the agent: with the reasons, as far as there
   * are any. It learns from them, and sees which of the reasons comes up again and again.
   */
  function notTaken(since) {
    const left = tables.all(`SELECT ${COLUMNS} FROM knowledge_proposals WHERE state IN ('left', 'late') AND run_id IS NOT NULL AND settled_at > ? ORDER BY id DESC LIMIT 60`, since).map(asProposal)
    const wrong = tables.all(`SELECT v.entry_id AS id, v.why, v.at FROM knowledge_votes v WHERE v.how = 'wrong' AND v.at > ? ORDER BY v.id DESC LIMIT 40`, since)
    return [
      ...left.map(({ what, when, entries: ids, state, leftWhy, settledAt }) => ({
        what: `提过“${DEEDS[what]}”，${state === 'late' ? '一周没有人看' : '没有收'}`, words: when ?? `第 ${ids.join('、')} 条`, why: state === 'late' ? '没有人说为什么' : `理由：${leftWhy || '没有写'}`, at: settledAt
      })),
      ...wrong.map(({ id, why, at }) => ({ what: `第 ${id} 条有人说不对`, words: tables.get(`SELECT json_extract(json, '$.when') AS words FROM knowledge_entries WHERE id = ?`, id)?.words ?? '', why: `理由：${why || '没有写'}`, at }))
    ]
  }

  function tidy() {
    const late = tables.run(`UPDATE knowledge_proposals SET state = 'late', settled_at = ? WHERE state = 'open' AND run_id IS NOT NULL AND at < ?`, now(), now() - WAITS_FOR).changes
    const gone = waiting('open').filter((one) => !isStanding(one))
    for (const { id } of gone) tables.run('DELETE FROM knowledge_proposals WHERE id = ?', id)
    // Whoever had something written down and has left the team since: nobody else has seen it, and nobody will.
    tables.run(`DELETE FROM knowledge_proposals WHERE state = 'own' AND owner_id NOT IN (SELECT value FROM json_each(?))`, JSON.stringify(store.listUsers().map(({ id }) => id)))
    return late + gone.length > 0
  }

  return { add, propose, addOwn, passOn, list, take, leave, takeAll, leaveAll, notTaken, tidy, entryOf }
}
