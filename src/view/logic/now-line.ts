/**
 * What a session is at right now, as the line under its conversation says it. It is read from the session's record
 * alone, which the lists read too: the conversation on screen does not change what it says.
 */
import { isClaude } from '../../agents'
import { isAtWork, lastSeen } from './states'
import { lasting } from './time'
import { waitingLine } from './waiting'
import { activity } from './work'
import type { Doing, Session, Turn } from '../../protocol'

/**
 * `away`: nobody knows. Its computer is not connected, and `text` is what it was at when last heard of; or it is of an
 * agent that does not write down whether it is open. `note`: what else there is to say of it, or that something is not known for sure.
 */
export type NowLine = { kind: 'running' | 'waiting' | 'away'; text: string; note: string }

/** An agent that thinks says something or does something sooner than this, mostly. */
const [LONG, MINUTE, HOUR] = [120_000, 60_000, 3_600_000]

/** When the step was begun that a session is at, if what was read of its conversation has it. @param turns oldest first */
export function begunAt(turns: Turn[], doing: Doing | null | undefined): number | null {
  const last = turns.at(-1)?.steps.at(-1)
  return (last?.kind === 'calls' && last.calls.findLast(({ name, output }) => name === doing?.name && output === '')?.at) || null
}

/** Nothing for a session in which nothing goes on. `now`: the time it is, for since when it waits, or nothing has come. */
export function nowLine(session: Pick<Session, 'agent' | 'state' | 'lastState' | 'doing' | 'mine' | 'owner' | 'preview' | 'updatedAt'>, now: number): NowLine | null {
  const { agent, state, lastState, doing, mine, owner, updatedAt } = session
  if (state === 'waiting') return { kind: 'waiting', ...waitingLine({ agent, doing, mine, owner }, now) }
  if (lastState) return { kind: 'away', text: `没连上，${lastSeen(lastState)}`, note: `${mine ? '会话所在的' : `${owner} 的`}电脑关机、睡眠或者断网时会这样，连上后自动更新。` }
  if (state === 'unknown') return { kind: 'away', text: '看不出现在开没开着', note: `${agent.name} 自己不记这个，会话在 Orca 里开着时才看得出来。` }
  if (!isAtWork(session)) return null
  // Only Claude Code notes that it waits. The files of another agent say no more than that a turn goes on.
  const mayWait = isClaude(agent) ? '' : `也可能停在等${mine ? '你' : ` ${owner} `}批准，这里看不出来。`
  const waited = now - updatedAt
  if (doing || waited < LONG) return { kind: 'running', text: doing ? activity(doing, false) : `${agent.name} 正在想`, note: mayWait }
  const long = waited < HOUR ? `${Math.floor(waited / MINUTE)} 分钟` : lasting(updatedAt, now)
  return { kind: 'running', text: `${agent.name} 没有动静，已经等了 ${long}`, note: `可能在重试。${mayWait}${mine ? '点“在 Orca 里打开”看一眼。' : ''}` }
}
