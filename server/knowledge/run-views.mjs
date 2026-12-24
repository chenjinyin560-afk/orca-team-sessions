/** The runs as they are kept, and what is shown of them. */
import { Refusal } from '../http.mjs'

/** The run that goes on. `at`: what the agents are at; `read`, `all`: how many of the sessions they have read; `stop`: ends them. @typedef {{ id: number, at: string, read: number, all: number, spent: object | null, toldAt: number, stop: (why: string) => void, isHalted: boolean }} Going */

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

  /**
   * What the agents did, for everybody to read. Once one of the sessions that they read is not open to all any more, neither is this: it quotes from them.
   * @returns {{ lines: { id: number, text: string }[], why: string }}
   */
  function logOf(id, after) {
    const run = one(id)
    if (!(run.sessions ?? []).every(({ id: sessionId }) => sources.mayRead(sessionId))) return { lines: [], why: '它读过的会话里，有的已经删掉或者不再共享，这份记录不能看了' }
    return { lines: tables.all('SELECT id, text FROM knowledge_log WHERE run_id = ? AND id > ? ORDER BY id LIMIT 500', run.id, Number(after) || 0), why: '' }
  }

  /** For the page: the last time, and the one that goes on. */
  function latest() {
    const rows = tables.all(`SELECT ${COLUMNS} FROM knowledge_runs WHERE json_extract(json, '$.kind') = 'night' ORDER BY id DESC LIMIT 2`).map(asRun)
    const show = (run) => {
      const { id, state, askedAt, beganAt, endedAt, agent, model, sessions = [], read = sessions.length, left = 0, unread = [], note = '', why = '', count = 0, dropped = [], written = null } = run
      const [going] = [now()]
      const at = going?.id === id ? going : null
      return { id, state, askedAt, beganAt, endedAt, agent, model, read, left, unread, note, why, count, dropped, written, spent: at?.spent ?? run.spent ?? null, step: at?.at ?? '', progress: at && { read: at.read, all: at.all } }
    }
    return {
      now: rows.filter(({ state }) => ['waiting', 'running'].includes(state)).map(show)[0] ?? null, last: rows.filter(({ state }) => ['done', 'failed', 'halted'].includes(state)).map(show)[0] ?? null,
      isFirst: isFirst(), month: { spent: month.spent(), isOver: month.isSpent() }
    }
  }

  /** What was tried of the standard, the newest first. */
  function trials() {
    const going = now()
    return tables.all(`SELECT ${COLUMNS} FROM knowledge_runs WHERE json_extract(json, '$.kind') = 'trial' ORDER BY id DESC LIMIT 3`).map(asRun)
      .map(({ id, state, askedAt, endedAt, why = '', outcomes = [], sessions = [], spent = null }) => ({ id, state, askedAt, endedAt, why, outcomes, titles: sessions.map(({ title }) => title), spent: going?.id === id ? going.spent ?? spent : spent, step: going?.id === id ? going.at : '' }))
  }

  return { one, queued, isFirst, logOf, latest, trials }
}
