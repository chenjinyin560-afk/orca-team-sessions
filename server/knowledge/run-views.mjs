/** The runs as they are kept, and what is shown of them. */
import { Refusal } from '../http.mjs'

/** The run that goes on. `at`: what the agents are at; `read`, `all`: how many of the sessions they have read; `halt`: ends it, from the moment on that it has its turn. @typedef {{ id: number, at: string, read: number, all: number, spent: object | null, toldAt: number, halt: AbortController }} Going */
/** Nothing of such a run is kept. What the agents had read by then nobody can take back from them; what they made of it goes. */
export const WITHDRAWN = '中途有会话不给读了，这次停下，写出来的都丢掉了'
/** Why nothing is to be seen of a run any more: what agents made of a session goes with it, whoever looks and wherever. */
const NOT_OPEN = '它读过的会话里，有的已经删掉，或者不再给读，所以这次写了什么不能看了'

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
    const shown = { ...run, spent: at?.spent ?? run.spent ?? null, step: at?.at ?? '', progress: at && { read: at.read, all: at.all }, notOpen: '' }
    if (isOpen(run)) return shown
    return { ...shown, step: at ? '正在停下' : '', sessions: [], outcomes: [], unread: [], note: '', dropped: [], written: null, notOpen: NOT_OPEN, why: run.why && run.why !== WITHDRAWN ? NOT_OPEN : run.why }
  }

  /**
   * What the agents did, for everybody to read. Once one of the sessions that they read is not open to all any more, neither is this: it quotes from them.
   * @returns {{ lines: { id: number, text: string }[], why: string }}
   */
  function logOf(id, after) {
    const run = one(id)
    if (!isOpen(run)) return { lines: [], why: NOT_OPEN }
    return { lines: tables.all('SELECT id, text FROM knowledge_log WHERE run_id = ? AND id > ? ORDER BY id LIMIT 500', run.id, Number(after) || 0), why: '' }
  }

  /** For the page: the last time, and the one that goes on. */
  function latest() {
    const rows = tables.all(`SELECT ${COLUMNS} FROM knowledge_runs WHERE json_extract(json, '$.kind') = 'night' ORDER BY id DESC LIMIT 2`).map(asRun)
    const show = (run) => {
      const { id, state, askedAt, beganAt, endedAt, agent, model, read = run.sessions?.length ?? 0, partly = 0, left = 0, unread = [], note = '', why = '', count = 0, dropped = [], written = null, notOpen, spent, step, progress } = asSeen(run)
      return { id, state, askedAt, beganAt, endedAt, agent, model, read, partly, left, unread, note, why, count, dropped, written, notOpen, spent, step, progress }
    }
    return {
      now: rows.filter(({ state }) => ['waiting', 'running'].includes(state)).map(show)[0] ?? null, last: rows.filter(({ state }) => ['done', 'failed', 'halted'].includes(state)).map(show)[0] ?? null,
      isFirst: isFirst(), month: { spent: month.spent(), isOver: month.whyNot() !== '' }
    }
  }

  /** What was tried of the standard, the newest first. */
  function trials() {
    return tables.all(`SELECT ${COLUMNS} FROM knowledge_runs WHERE json_extract(json, '$.kind') = 'trial' ORDER BY id DESC LIMIT 3`).map(asRun)
      .map((run) => asSeen(run)).map(({ id, state, askedAt, endedAt, why = '', outcomes = [], sessions = [], spent, step, notOpen }) => ({ id, state, askedAt, endedAt, why: why || notOpen, outcomes, titles: sessions.map(({ title }) => title), spent, step }))
  }

  return { one, queued, isFirst, isOpen, logOf, latest, trials }
}
