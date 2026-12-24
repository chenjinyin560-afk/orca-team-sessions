/**
 * What a session is at right now, as the line under its conversation says it. It is read from the session's record
 * alone, which the lists read too: the conversation on screen does not change what it says.
 */
import { activity } from './work'
import type { Session, SessionState } from '../../protocol'

/** `away`: its computer is not connected, so nobody knows; `text` is what it was at when last heard of. */
export type NowLine = { kind: 'running' | 'waiting' | 'away'; text: string; note: string }

const LAST_SEEN: Record<SessionState, string> = { starting: '在运行', working: '在运行', waiting: '在等人确认', idle: '开着', closed: '没打开' }

/** Its agent is at work; one that waits for its owner is not. */
export const isRunning = (state: SessionState): boolean => state === 'working' || state === 'starting'

/** Nothing for a session in which nothing goes on. */
export function nowLine({ state, lastState, doing, mine, owner }: Pick<Session, 'state' | 'lastState' | 'doing' | 'mine' | 'owner'>): NowLine | null {
  if (state === 'waiting') return { kind: 'waiting', text: `等${mine ? '你' : owner}本人确认${doing ? `：${activity(doing, true)}` : ''}`, note: '' }
  if (lastState) return { kind: 'away', text: `没连上，最后看到时${LAST_SEEN[lastState]}`, note: `${mine ? '会话所在的' : `${owner} 的`}电脑关机、睡眠或者断网时会这样，连上后自动更新。` }
  if (!isRunning(state)) return null
  return { kind: 'running', text: doing ? activity(doing, false) : 'Claude 正在想', note: '' }
}
