/** What comes of a run: what the agents brought is looked through and goes where somebody decides about it; or it is only kept, where they did not get to their end. */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { checked } from './form.mjs'

export const ALL_GONE = '这次要读的会话都删掉了，或者不再共享'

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
   * @param {{ why: string, results: any[], note: string, unread: { name: string, why: string }[], spent: object, sessions: { name: string, to: number }[], isHalted: boolean }} came `sessions`: with up to where each was read, which is known by now. `unread`: by what was seen here and not by what an agent says; those are due again the next time
   */
  function finish(id, { why, results, note, unread, spent, sessions, isHalted }) {
    const run = { ...one(id), sessions }
    const about = { note, spent }
    const isGone = ({ id: sessionId }) => !sources.mayRead(sessionId)
    const look = (result, kinds) => checked(result, { run, entries, sources, kinds })
    const kinds = standards.kinds()
    if (isHalted || why) {
      // It did not come to its end. What there is by now is kept to be looked at, and nothing is made of it by itself.
      const { changes, dropped } = results.at(-1) && run.kind === 'night' ? look(results.at(-1), kinds) : { changes: [], dropped: [] }
      return end(id, isHalted ? 'halted' : 'failed', { ...about, why: isHalted ? '' : why, dropped, written: changes.length > 0 ? { changes } : null })
    }
    if (run.sessions.every(isGone)) return end(id, 'failed', { ...about, why: ALL_GONE })
    if (run.kind === 'trial') return end(id, 'done', { ...about, outcomes: run.texts.map(({ name, kinds: own }, nth) => ({ name, ...look(results[nth], own) })).map(({ name, changes, dropped }) => ({ name, changes, dropped })) })
    const whyNot = new Map(unread.map((one) => [one.name, one.why]))
    const read = run.sessions.filter((one) => !isGone(one) && !whyNot.has(one.name))
    const found = look(results[0], kinds)
    tables.together(() => {
      const made = proposals.add(id, found.changes)
      for (const one of found.used) tables.run('INSERT INTO knowledge_checked (run_id, entry_id, how, session_id, at) VALUES (?, ?, ?, ?, ?)', id, one.entry, one.how, one.sessionId, now())
      roots.found(id, found.roots, found.rootsSeen)
      standards.propose(found.standard)
      skill.plan(id, found.skill, made)
      sources.noteRead(read)
      end(id, 'done', {
        ...about, count: made.length, dropped: found.dropped, read: read.length, left: run.left + run.sessions.length - read.length,
        unread: run.sessions.filter((one) => !read.includes(one)).map((one) => (isGone(one) ? { title: '', why: '中途删掉了，或者不再共享' } : { title: one.title, why: whyNot.get(one.name) }))
      })
    })
    roots.proposeSkills(id, found.skills)
    skill.refresh()
    changed()
  }

  /** What a run had written before it ended too early goes among what is to be looked at, like that of any other. */
  function takeWritten(id) {
    const run = one(id)
    if (!run.written) throw new Refusal(410, 'gone', '那几处已经放进去了')
    const { length: count } = proposals.add(run.id, run.written.changes)
    put({ ...run, written: null })
    changed()
    return { count }
  }

  return { put, end, finish, takeWritten }
}
