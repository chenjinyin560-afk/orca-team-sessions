/** A run has its turn: which sessions it is about is settled now, and not when it was asked for. */
import { now } from '../clock.mjs'
import { FIRST_SESSIONS } from './settings.mjs'

const ALL_GONE = '这次要读的会话都删掉了，或者不再共享'
/** What the agents did, line by line, is kept of so many runs. */
const LOGS_KEPT = 10

/**
 * @param {{ tables: import('./tables.mjs').Tables, changed: (about?: string) => void, settings: ReturnType<typeof import('./settings.mjs').createSettings>, sources: ReturnType<typeof import('./sources.mjs').createSources>, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   isFirst: () => boolean, put: (run: any) => void }} parts
 */
export function createRunBegins({ tables, changed, settings, sources, entries, isFirst, put }) {
  return function begin(run) {
    const most = settings.get().sessions
    const { sessions: found, left } = run.kind === 'trial' ? { sessions: run.picked.filter(sources.mayRead).map(sources.whole), left: 0 } : sources.due(isFirst() ? Math.min(FIRST_SESSIONS, most) : most)
    if (found.length === 0) throw new Error(ALL_GONE)
    const copies = sources.copiesAmong(found.map((session) => session.id))
    const names = new Map(found.map((session, nth) => [session.id, `s${String(nth + 1).padStart(2, '0')}`]))
    const sessions = found.map((session) => ({ ...session, name: names.get(session.id), copyOf: names.get(copies.get(session.id)) ?? null, original: copies.get(session.id) ?? null }))
    put({ ...run, state: 'running', beganAt: now(), endedAt: null, sessions, left, revs: Object.fromEntries(entries.revs()) })
    tables.run(`DELETE FROM knowledge_log WHERE run_id NOT IN (SELECT id FROM knowledge_runs WHERE json_extract(json, '$.kind') != 'wall' ORDER BY id DESC LIMIT ?)`, LOGS_KEPT)
    changed('night')
  }
}
