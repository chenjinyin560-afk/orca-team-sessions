/**
 * What the agents found in the sessions, each a difference from the knowledge as it is: something new, another wording, several
 * that say the same, or one that is of no use any more. Nothing of it holds before an administrator has published it (`found.mjs`).
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { fieldsFrom } from './entries.mjs'

const DAY = 86_400_000
/** What nobody has looked at for so long is not shown any more. The agent hears of it, and finds it again if it comes up again. */
export const WAITS_FOR = 7 * DAY
const DEEDS = { new: '新的', change: '改了', merge: '合并了', out: '去掉了' }
export const MOST_WHY = 200

/**
 * @param {{ tables: import('./tables.mjs').Tables, entries: ReturnType<typeof import('./entries.mjs').createEntries>, sources: ReturnType<typeof import('./sources.mjs').createSources>,
 *   standards: ReturnType<typeof import('./standards.mjs').createStandards> }} parts
 */
export function createProposals({ tables, entries, sources, standards }) {

  const asProposal = ({ json, ...row }) => ({ ...row, ...JSON.parse(json) })
  const COLUMNS = 'id, run_id AS runId, state, at, settled_by AS settledBy, settled_at AS settledAt, json'

  /**
   * What an agent found, already looked through by `form.mjs`; each with `revs`, the entries as it had read them. What was found the time before and nobody has looked at makes room.
   * @returns {number[]} their ids, in the same order
   */
  function add(runId, changes) {
    lapse()
    return changes.map((change) => {
      // The same, or about the same entry, as one that still waits: the newer one knows more.
      for (const old of waiting()) if (isSame(old, change)) settle(old, 'late', null)
      return Number(tables.run(`INSERT INTO knowledge_proposals (run_id, state, at, json) VALUES (?, 'open', ?, ?)`, runId, now(), JSON.stringify(change)).lastInsertRowid)
    })
  }

  const lapse = () => tables.run(`UPDATE knowledge_proposals SET state = 'late', settled_at = ? WHERE state = 'open' AND run_id IS NOT NULL AND at < ?`, now(), now() - WAITS_FOR).changes
  const isSame = (one, other) => (one.what === 'new' && other.what === 'new' ? one.when === other.when : one.entries.some((id) => other.entries.includes(id)))
  const waiting = () => tables.all(`SELECT ${COLUMNS} FROM knowledge_proposals WHERE state = 'open' AND run_id IS NOT NULL ORDER BY id`).map(asProposal)
  /** What came out of sessions that were deleted since, or are shared no longer, goes with them: also if only one of several is, as nobody can tell which of the words are from there. */
  const isStanding = ({ places }) => places.every(({ sessionId }) => sources.mayRead(sessionId))

  /** All that waits. `isOutdated`: somebody has changed the entry since. */
  function list() {
    const revs = entries.revs()
    return waiting().filter(isStanding).map((one) => ({ ...one, isOutdated: one.entries.some((id) => one.revs?.[id] !== undefined && one.revs[id] !== revs.get(id)) }))
  }

  function one(id) {
    const found = list().find((proposal) => proposal.id === id)
    if (!found) throw new Refusal(410, 'gone', '这一处已经有人处理过了')
    return found
  }

  const settle = ({ id }, state, user, why) => {
    tables.run(`UPDATE knowledge_proposals SET state = ?, settled_by = ?, settled_at = ?, json = json_set(json, '$.leftWhy', ?) WHERE id = ?`, state, user?.id ?? null, state === 'open' ? null : now(), why ?? '', id)
  }

  /** Does it, only as a part of `entries.change`. @returns {() => void} the way back: the entries are again as they were, and the difference waits as before */
  function apply(user, proposal) {
    const before = proposal.entries.map(entries.one)
    const { what, kind, when, do: act, good, repository, signs, said, sure, why, places } = proposal
    const taken = { kind, when, do: act, good, repository, signs, said, sure, why, places: places.map(({ sessionId, seq, quote }) => ({ sessionId, seq, quote })), by: user.id, at: now() }
    let made = null
    if (what === 'out') entries.put({ ...before[0], state: 'no' })
    else if (what === 'new') made = entries.add({ state: 'on', ...taken })
    else {
      const [first, ...others] = before
      entries.put({ ...first, state: 'on', ...taken })
      for (const other of others) entries.put({ ...other, state: 'no' })
    }
    if (made) rewrite(proposal.id, { made })
    settle(proposal, 'taken', user)
    const takeBack = entries.takingBack(made ? [{ ...entries.one(made), state: 'no' }] : before)
    return () => {
      takeBack()
      settle(proposal, 'open', null)
    }
  }

  /** Other words in it, or more of them; the rest stays. */
  const rewrite = (id, more) => void tables.run('UPDATE knowledge_proposals SET json = json_patch(json, ?) WHERE id = ?', JSON.stringify(more), id)

  function asFields(proposal, edited) {
    const { when, do: act, good, repository, kind, signs } = fieldsFrom({ ...proposal, ...edited }, { byAgent: false, kinds: standards.kinds() })
    return { when, do: act, good, repository, kind, signs }
  }

  /** @param {unknown} why in one press, or a few words: the agent reads it the next time. It can be said a moment after, by whoever did not want it */
  function leave(user, id, why) {
    const words = String(why ?? '').trim().slice(0, MOST_WHY)
    if (words && tables.run(`UPDATE knowledge_proposals SET json = json_set(json, '$.leftWhy', ?) WHERE id = ? AND state = 'left' AND settled_by = ?`, words, id, user.id).changes > 0) return { undo: null }
    const proposal = one(id)
    settle(proposal, 'left', user, words)
    return { undo: entries.undoable(user, () => settle(proposal, 'open', null)) }
  }

  const isTaken = (id) => tables.get(`SELECT 1 FROM knowledge_proposals WHERE id = ? AND state = 'taken'`, id) !== undefined

  /** Which entry came of one; null while none did. */
  function entryOf(id) {
    return tables.get(`SELECT json_extract(json, '$.made') AS made FROM knowledge_proposals WHERE id = ? AND state = 'taken'`, id)?.made ?? null
  }

  /** What was found and not wanted, for the agent: with the reasons, as far as there are any. It learns from them, and sees which of the reasons comes up again and again. */
  function notTaken(since) {
    return tables.all(`SELECT ${COLUMNS} FROM knowledge_proposals WHERE state IN ('left', 'late') AND run_id IS NOT NULL AND settled_at > ? ORDER BY id DESC LIMIT 60`, since).map(asProposal)
      .map(({ what, when, entries: ids, state, leftWhy, settledAt }) => ({
        what: `提过“${DEEDS[what]}”，${state === 'late' ? '一周没有人看' : '没有发布'}`, words: when ?? `第 ${ids.join('、')} 条`, why: `理由：${leftWhy || '没有写'}`, at: settledAt
      }))
  }

  /** @returns whether anything was different by it */
  function tidy() {
    const gone = waiting().filter((one) => !isStanding(one))
    for (const { id } of gone) tables.run('DELETE FROM knowledge_proposals WHERE id = ?', id)
    return lapse() + gone.length > 0
  }

  return { add, list, one, leave, apply, settle, rewrite, asFields, notTaken, tidy, entryOf, isTaken }
}
