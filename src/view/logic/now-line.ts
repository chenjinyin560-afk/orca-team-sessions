/**
 * What a session is at right now, as the line under its conversation says it. It is read from the session's record
 * alone, which the lists read too: the conversation on screen does not change what it says.
 */
import { isClaude } from '../../agents'
import { isRunning, lastSeen } from './states'
import { waitingLine } from './waiting'
import { activity } from './work'
import type { Doing, Session, Turn } from '../../protocol'

/**
 * `away`: nobody knows. Its computer is not connected, and `text` is what it was at when last heard of; or it is of an
 * agent that does not write down whether it is open. `note`: what else there is to say of it, or that something is not known for sure.
 */
export type NowLine = { kind: 'running' | 'waiting' | 'away'; text: string; note: string }

/** When the step was begun that a session is at, if what was read of its conversation has it. @param turns oldest first */
export function begunAt(turns: Turn[], doing: Doing | null | undefined): number | null {
  const last = turns.at(-1)?.steps.at(-1)
  return (last?.kind === 'calls' && last.calls.findLast(({ name, output }) => name === doing?.name && output === '')?.at) || null
}

/** Nothing for a session in which nothing goes on. `now`: the time it is, for since when it waits. */
export function nowLine({ agent, state, lastState, doing, mine, owner }: Pick<Session, 'agent' | 'state' | 'lastState' | 'doing' | 'mine' | 'owner'>, now: number): NowLine | null {
  if (state === 'waiting') return { kind: 'waiting', ...waitingLine({ agent, doing, mine, owner }, now) }
  if (lastState) return { kind: 'away', text: `没连上，${lastSeen(lastState)}`, note: `${mine ? '会话所在的' : `${owner} 的`}电脑关机、睡眠或者断网时会这样，连上后自动更新。` }
  if (state === 'unknown') return { kind: 'away', text: '看不出现在开没开着', note: `${agent.name} 自己不记这个，会话在 Orca 里开着时才看得出来。` }
  if (!isRunning(state)) return null
  // Only Claude Code notes that it waits. The files of another agent say no more than that a turn goes on.
  return { kind: 'running', text: doing ? activity(doing, false) : `${agent.name} 正在想`, note: isClaude(agent) ? '' : `也可能停在等${mine ? '你' : ` ${owner} `}批准，这里看不出来。` }
}
