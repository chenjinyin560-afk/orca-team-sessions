/** What a session is at, and a computer, in words. Both panels say it with these. */
import type { SessionState } from '../../protocol'

/** `claude-opus-5-6` is `opus-5-6` here: every session in these lists is Claude's. */
export const shortModel = (model?: string) => model?.replace(/^claude-/, '')

export const isRunning = (state: SessionState) => state === 'working' || state === 'starting'

const LAST_SEEN: Record<SessionState, string> = { starting: '在运行', working: '在运行', waiting: '在等人确认', idle: '开着', closed: '没打开' }

/** For a session whose computer is not connected: it may still run there, or not. */
export const lastSeen = (state: SessionState) => `最后看到时${LAST_SEEN[state]}`

/** Why a computer is not connected any more. */
export const takenBy = (name: string) => `这台电脑上的系统账号现在由 ${name} 使用，你原来的连接已经停了。请换成你自己的系统账号；要用回这个，先请 ${name} 断开`
