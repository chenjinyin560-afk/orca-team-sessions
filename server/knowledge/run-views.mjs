/** The runs as they are kept, and what is shown of them. */
import { Refusal } from '../http.mjs'

/** The run that goes on. `at`: what the agents are at; `progress`: how many of the sessions they have read; `halt`: ends it, from the moment on that it has its turn; `quoted`: the sessions besides its own of which its agents can read something. @typedef {{ id: number, at: string, progress: { read: number, unread: number, all: number } | null, spent: object | null, toldAt: number, halt: AbortController, quoted: { id: string }[] }} Going */
/** Nothing of such a run is kept. What the agents had read by then nobody can take back from them; what they made of it goes. */
export const WITHDRAWN = '中途有会话不给读了，这次停下，写出来的都丢掉了'
/** Why nothing is to be seen of a run any more: what agents made of a session goes with it, whoever looks and wherever. */
const NOT_OPEN = '它读过的会话里，有的已经删掉，或者不再给读，所以这次写了什么不能看了'
/** Without anything that can be from a session: also why it failed can have the name of one in it. */
const wordless = (run) => ({ sessions: [], unread: [], note: '', dropped: [], count: 0, why: run.why && run.why !== WITHDRAWN ? NOT_OPEN : run.why })

/** A run as it is kept once a session of it is gone for good: that there was one, and what it has cost. @param {(id: string) => boolean} isThere */
export function asClosed(run, isThere) {
  const { kind, agent, model, spent, read, partly, left, tried } = run
  return { kind, agent, model, spent, read, partly, left, ...wordless(run), tried: tried?.filter(({ id }) => isThere(id)), sessions: run.sessions.map((one) => (isThere(one.id) ? one : { id: null })) }
}

/**
 * @param {{ tables: import('./tables.mjs').Tables, sources: ReturnType<typeof import('./sources.mjs').createSources>, month: ReturnType<typeof import('./month.mjs').createMonth>, now: () => Going | null }} parts `now`: the one that goes on
 */
export function createRunViews({ tables, sources, month, now }) {
  const asRun = ({ id, state, askedAt, askedBy, beganAt, endedAt, json }) => ({ id, state, askedAt, askedBy, beganAt, endedAt, ...JSON.parse(json) })
  const COLUMNS = 'id, state, asked_at AS askedAt, asked_by AS askedBy, began_at AS beganAt, ended_at AS endedAt, json'
  const queued = () => tables.all(`SELECT ${COLUMNS} FROM knowledge_runs WHERE state = 'waiting' ORDER BY id`).map(asRun)
  const one = (id) => {
    const row = tables.get(`SELECT ${COLUMNS} FROM knowledge_runs WHERE id = ?`, Number(id) || 0)
    if (!row) throw new Refusal(404, 'not_found', '没有这一次整理')
    return asRun(row)
  }

  /** Until one has come to its end. */
  const isFirst = () => tables.get(`SELECT 1 FROM knowledge_runs WHERE state = 'done' AND json_extract(json, '$.kind') = 'night'`) === undefined

  /** Whether what a run brought may still be seen. */
  const isOpen = (run) => sources.areOpen(run.sessions ?? [])

  /** A run as anybody may see it now: all that is shown of one comes from here. What it is at and why it failed can have the name of a session in it, or what was said there. */
  function asSeen(run) {
    const at = run.endedAt === null && now()?.id === run.id ? now() : null
    const shown = { ...run, spent: at?.spent ?? run.spent ?? null, step: at?.at ?? '', progress: at?.progress ?? null, notOpen: '' }
    if (isOpen(run)) return shown
    return { ...shown, ...wordless(run), step: at ? '正在停下' : '', notOpen: NOT_OPEN }
  }

  /** For the page: the last time, and the one that goes on. */
  function latest() {
    const rows = tables.all(`SELECT ${COLUMNS} FROM knowledge_runs WHERE json_extract(json, '$.kind') = 'night' ORDER BY id DESC LIMIT 2`).map(asRun)
    const show = (run) => {
      const { id, state, askedAt, beganAt, endedAt, agent, model, read = run.sessions?.length ?? 0, partly = 0, left = 0, unread = [], note = '', why = '', count = 0, dropped = [], notOpen, spent, step, progress } = asSeen(run)
      return { id, state, askedAt, beganAt, endedAt, agent, model, read, partly, left, unread, note, why, count, dropped, notOpen, spent, step, progress }
    }
    return {
      now: rows.filter(({ state }) => ['waiting', 'running'].includes(state)).map(show)[0] ?? null, last: rows.filter(({ state }) => ['done', 'failed', 'halted'].includes(state)).map(show)[0] ?? null,
      month: { spent: month.spent(), isOver: month.whyNot() !== '' }
    }
  }

  return { one, queued, isFirst, isOpen, latest }
}
