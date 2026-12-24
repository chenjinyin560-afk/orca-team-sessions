/** What comes of a run: what the agents brought is looked through and goes where somebody decides about it; or it is only kept, where they did not get to their end. */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { checked } from './form.mjs'

export const ALL_GONE = '这次要读的会话都删掉了，或者不再共享'
/** Nothing of such a run is kept. What the agents had read by then nobody can take back from them; what they made of it goes. */
export const WITHDRAWN = '中途有会话不给读了，这次停下，写出来的都丢掉了'
/** So many times somebody was at the same piece of a session and got no line further: then it is passed over, or it would cost something every night. */
const TRIED_MOST = 3

/**
 * @param {{ tables: import('./tables.mjs').Tables, changed: (about?: string) => void, one: ReturnType<typeof import('./run-views.mjs').createRunViews>['one'], sources: ReturnType<typeof import('./sources.mjs').createSources>, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   standards: ReturnType<typeof import('./standards.mjs').createStandards>, roots: ReturnType<typeof import('./roots.mjs').createRoots>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createRunEnds({ tables, changed, one, sources, entries, standards, roots, proposals, skill }) {
  function put({ id, state, askedAt: _, askedBy: __, beganAt, endedAt, ...about }) {
    tables.run('UPDATE knowledge_runs SET state = ?, began_at = ?, ended_at = ?, json = ? WHERE id = ?', state, beganAt, endedAt, JSON.stringify(about), id)
  }

  /** @param {'done' | 'failed' | 'halted'} state @param {{ why?: string, spent?: object | null }} more */
  function end(id, state, more) {
    const run = one(id)
    put({ ...run, ...more, spent: more.spent ?? null, texts: undefined, state, endedAt: now() })
    changed('night')
  }

  /**
   * @param {{ why: string, results: any[], note: string, unread: import('./night.mjs').Unread, upTo: import('./night.mjs').UpTo, spent: object | null, sessions: { id: string, name: string, title: string, from: number, to: number }[], isHalted: boolean, isWithdrawn: boolean }} came `sessions`: with up to where each was laid out, which is known by now. `upTo`, `unread`: how far each was read, by what was seen here and not by what an agent says; what is left is due the next time
   */
  function finish(id, { why, results, note, unread, upTo, spent, sessions, isHalted, isWithdrawn }) {
    const run = { ...one(id), sessions }
    if (isWithdrawn || !sources.areOpen(sessions)) return discard(id, spent)
    const about = { note, spent }
    const look = (result, kinds) => checked(result, { run, entries, sources, kinds })
    const kinds = standards.kinds()
    if (isHalted || why) {
      // It did not come to its end. What there is by now is kept to be looked at, and nothing is made of it by itself.
      const { changes, dropped } = results.at(-1) && run.kind === 'night' ? look(results.at(-1), kinds) : { changes: [], dropped: [] }
      return end(id, isHalted ? 'halted' : 'failed', { ...about, why: isHalted ? '' : why, dropped, written: changes.length > 0 ? { changes } : null })
    }
    if (run.kind === 'trial') return end(id, 'done', { ...about, outcomes: run.texts.map(({ name, kinds: own }, nth) => ({ name, ...look(results[nth], own) })).map(({ name, changes, dropped }) => ({ name, changes, dropped })) })
    const notRead = new Map(unread.map((one) => [one.name, one]))
    const tried = sessions.filter(({ name }) => notRead.get(name)?.wasTried)
    const passedOver = tried.filter(isStuck)
    /** What was laid out of one, a copy, can be nothing at all: then there was nothing in it to be read. */
    const read = sessions.filter(({ name }) => !notRead.has(name)).map((session) => ({ ...session, to: upTo.get(session.name) ?? session.to }))
    const partly = read.filter(({ name, isCut }) => isCut || (upTo.get(name) ?? null) !== null).length
    const found = look(results[0], kinds)
    tables.together(() => {
      const made = proposals.add(id, found.changes)
      for (const one of found.used) tables.run('INSERT INTO knowledge_checked (run_id, entry_id, how, session_id, at) VALUES (?, ?, ?, ?, ?)', id, one.entry, one.how, one.sessionId, now())
      roots.found(id, found.roots, found.rootsSeen)
      standards.propose(found.standard)
      skill.plan(id, found.skill, made)
      sources.noteRead([...read, ...passedOver])
      end(id, 'done', {
        ...about, count: made.length, dropped: found.dropped, read: read.length, partly, left: run.left + notRead.size - passedOver.length, tried: tried.map(({ id: sessionId, from }) => ({ id: sessionId, from })),
        unread: sessions.filter(({ name }) => notRead.has(name)).map((one) => ({ title: one.title, why: `${notRead.get(one.name).why}${passedOver.includes(one) ? `。${TRIED_MOST} 次都没有读成，这一段跳过了` : ''}` }))
      })
    })
    roots.proposeSkills(id, found.skills)
    skill.refresh()
    changed()
  }

  function discard(id, spent) {
    tables.run('DELETE FROM knowledge_log WHERE run_id = ?', id)
    end(id, 'failed', { spent, why: WITHDRAWN })
  }

  function isStuck({ id, from }) {
    const before = tables.all(`SELECT json_extract(json, '$.tried') AS tried FROM knowledge_runs WHERE json_type(json, '$.tried') = 'array' ORDER BY id DESC LIMIT 20`)
    return before.filter(({ tried }) => JSON.parse(tried).some((one) => one.id === id && one.from === from)).length + 1 >= TRIED_MOST
  }

  /** What a run had written before it ended too early goes among what is to be looked at, like that of any other. */
  function takeWritten(id) {
    const run = one(id)
    if (!sources.areOpen(run.sessions ?? [])) throw new Refusal(410, 'gone', WITHDRAWN)
    if (!run.written) throw new Refusal(410, 'gone', '那几处已经放进去了')
    const { length: count } = proposals.add(run.id, run.written.changes)
    put({ ...run, written: null })
    changed()
    return { count }
  }

  return { put, end, finish, takeWritten }
}
