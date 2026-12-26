/** What comes of a run: what the agents brought is looked through and goes where an administrator decides about it, also where they did not get to their end. */
import { now } from '../clock.mjs'
import { BUDGET_GONE } from './agent/kinds.mjs'
import { checked } from './form.mjs'
import { WITHDRAWN } from './run-views.mjs'

/** So many times somebody was at the same piece of a session and nothing came of it, whether the run came to its end or not: then it is passed over, or it would cost something every night. */
const TRIED_MOST = 3

/**
 * @param {{ tables: import('./tables.mjs').Tables, changed: (about?: string) => void, one: ReturnType<typeof import('./run-views.mjs').createRunViews>['one'], sources: ReturnType<typeof import('./sources.mjs').createSources>, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   standards: ReturnType<typeof import('./standards.mjs').createStandards>, proposeSkills: ReturnType<typeof import('./skills-found.mjs').createSkillsFound>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createRunEnds({ tables, changed, one, sources, entries, standards, proposeSkills, proposals, skill }) {
  function put({ id, state, askedAt: _, askedBy: __, beganAt, endedAt, ...about }) {
    tables.run('UPDATE knowledge_runs SET state = ?, began_at = ?, ended_at = ?, json = ? WHERE id = ?', state, beganAt, endedAt, JSON.stringify(about), id)
  }

  /** @param {'done' | 'failed' | 'halted'} state @param {{ why?: string, spent?: object | null }} more */
  function end(id, state, more) {
    const run = one(id)
    put({ ...run, ...more, spent: more.spent ?? null, state, endedAt: now() })
    changed('night')
  }

  /**
   * @param {{ why: string, result: any, note: string, unread: import('./night.mjs').Unread, upTo: import('./night.mjs').UpTo, spent: object | null, sessions: { id: string, name: string, title: string, from: number, to: number }[], isHalted: boolean, isVoid: boolean, wasForNothing: boolean }} came `sessions`: with up to where each was laid out, which is known by now. `upTo`, `unread`: how far each was read, by what was seen here and not by what an agent says; what is left is due the next time. `isVoid`: nothing of it may be kept, as a session of which something was in there is not open any more; `wasForNothing`: see `night.mjs`
   */
  function finish(id, { why, result, note, unread, upTo, spent, sessions, isHalted, isVoid, wasForNothing }) {
    const run = { ...one(id), sessions }
    if (isVoid || !sources.areOpen(sessions)) return discard(id, spent)
    const notRead = new Map(unread.map((one) => [one.name, one]))
    /** What was laid out of one, a copy, can be nothing at all: then there was nothing in it to be read. */
    const read = sessions.filter(({ name }) => !notRead.has(name)).map((session) => ({ ...session, to: upTo.get(session.name) ?? session.to }))
    const tried = [...sessions.filter(({ name }) => notRead.get(name)?.wasTried), ...(wasForNothing ? read : [])]
    const passedOver = tried.filter(isStuck)
    const about = {
      note, spent, tried: tried.map(({ id: sessionId, from }) => ({ id: sessionId, from })),
      unread: sessions.filter(({ name }) => notRead.has(name) || passedOver.some((one) => one.name === name)).map(({ name, title }) => ({
        title, why: `${notRead.get(name)?.why ?? '读了，没有整理出来'}${passedOver.some((one) => one.name === name) ? `。${TRIED_MOST} 次都没有成，这一段跳过了` : ''}`
      }))
    }
    const found = checked(result, { run, entries, sources, kinds: standards.kinds() })
    if (isHalted || why) {
      // What there is by now is looked at like that of any other night; the sessions are read again the next time.
      tables.together(() => {
        const { length: count } = proposals.add(id, found.changes, [])
        sources.noteRead(passedOver)
        const how = why === BUDGET_GONE ? `${why}。停下时 ${sessions.length} 个会话读了 ${read.length} 个，写好了 ${count} 处${count > 0 ? '，都留着' : ''}；下次还读这几个会话` : why
        end(id, isHalted ? 'halted' : 'failed', { ...about, why: isHalted ? '' : how, dropped: found.dropped, count, read: read.length })
      })
      return changed()
    }
    const partly = read.filter(({ name, isCut }) => isCut || (upTo.get(name) ?? null) !== null).length
    tables.together(() => {
      const made = proposals.add(id, found.changes, read)
      skill.plan(id, found.skill, found.changes, made)
      sources.noteRead([...read, ...passedOver])
      end(id, 'done', {
        ...about, count: made.length, dropped: found.dropped, read: read.length, partly, left: run.left + notRead.size - passedOver.length })
    })
    proposeSkills(id, found.skills)
    changed()
  }

  function discard(id, spent) {
    end(id, 'failed', { spent, why: WITHDRAWN })
  }

  function isStuck({ id, from }) {
    const before = tables.all(`SELECT json_extract(json, '$.tried') AS tried FROM knowledge_runs WHERE json_type(json, '$.tried') = 'array' ORDER BY id DESC LIMIT 20`)
    return before.filter(({ tried }) => JSON.parse(tried).some((one) => one.id === id && one.from === from)).length + 1 >= TRIED_MOST
  }

  return { put, end, finish }
}
