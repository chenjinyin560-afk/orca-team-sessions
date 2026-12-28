/** A run has its turn: which sessions it is about is settled now, and not when it was asked for. */
import { now } from '../clock.mjs'
import { FIRST_SESSIONS } from './settings.mjs'

const ALL_GONE = '这次要读的会话都删掉了，或者不再共享'

/**
 * @param {{ changed: (about?: string) => void, settings: ReturnType<typeof import('./settings.mjs').createSettings>, sources: ReturnType<typeof import('./sources.mjs').createSources>, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   isFirst: () => boolean, put: (run: any) => void }} parts
 */
export function createRunBegins({ changed, settings, sources, entries, isFirst, put }) {
  return function begin(run) {
    const most = settings.get().sessions
    const { sessions: found, left } = sources.due(isFirst() ? Math.min(FIRST_SESSIONS, most) : most)
    if (found.length === 0) throw new Error(ALL_GONE)
    const copies = sources.copiesAmong(found.map((session) => session.id))
    const names = new Map(found.map((session, nth) => [session.id, `s${String(nth + 1).padStart(2, '0')}`]))
    const sessions = found.map((session) => ({ ...session, name: names.get(session.id), copyOf: copies.has(session.id) ? names.get(copies.get(session.id)) ?? '别的会话' : null, original: copies.get(session.id) ?? null }))
    put({ ...run, state: 'running', beganAt: now(), endedAt: null, sessions, left, revs: Object.fromEntries(entries.revs()) })
    changed('night')
  }
}
