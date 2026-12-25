/** What a session is at, and a computer, in words. Both panels say it with these. */
import type { Session, SessionState } from '../../protocol'

/** `claude-opus-5-6` is `opus-5-6` here: that it is Claude's is said beside it. */
export const shortModel = (model?: string) => model?.replace(/^claude-/, '')

/** Somewhere, whether or not anything goes on in it. */
export const isOpen = (state: SessionState) => state !== 'closed' && state !== 'unknown'

/** Its agent is at work; one that waits for its owner is not. */
export const isRunning = (state: SessionState): boolean => state === 'working' || state === 'starting'
/** The same of a session: one that came to no answer is at work no more, though its program may go on saying so; unless it tries again by itself. */
export const isAtWork = ({ state, doing, preview }: Pick<Session, 'state' | 'doing' | 'preview'>): boolean => isRunning(state) && (Boolean(doing) || !preview?.failed || Boolean(preview.retry))
/** Nothing goes on in it, as far as that can be told: of an agent that notes nothing of it and does not run in Orca, nobody knows. Codex notes in its files that it is at work. */
export const isResting = (session: Pick<Session, 'state' | 'doing' | 'preview' | 'agent'>): boolean => session.state !== 'waiting' && !isAtWork(session) && (session.state !== 'unknown' || session.agent.kind === 'codex')

const LAST_SEEN: Record<SessionState, string> = { starting: '在运行', working: '在运行', waiting: '在等人确认', idle: '开着', closed: '没打开', unknown: '不知道开没开着' }

/** For a session whose computer is not connected: it may still run there, or not. */
export const lastSeen = (state: SessionState) => `最后看到时${LAST_SEEN[state]}`

/** Why a computer is not connected any more. */
export const takenBy = (name: string) => `这台电脑上的系统账号现在由 ${name} 使用，你原来的连接已经停了。请换成你自己的系统账号；要用回这个，先请 ${name} 断开`
