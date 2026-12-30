/**
 * What a session is at right now, as the line under its conversation says it. It is read from the session's record
 * alone, which the lists read too: the conversation on screen does not change what it says.
 */
import { noAnswerIn } from '../../../host/no-answer.mjs'
import { isClaude } from '../../agents'
import { whyNot } from './no-answer'
import { isAtWork, lastSeen } from './states'
import { lasting } from './time'
import { waitingLine } from './waiting'
import { newestIn } from './what-is-new'
import { activity } from './work'
import type { Doing, Preview, Session, Turn } from '../../protocol'

/**
 * `away`: its computer is not connected, and `text` is what it was at when last heard of. `note`: what else there is to say of it, or that something is not known for sure.
 * `lasts`: how long that goes on, for before `text`; it is another every second.
 */
export type NowLine = { kind: 'running' | 'waiting' | 'away'; text: string; note: string; lasts?: string }

/** Whoever sees nothing come for longer than this is told so: an agent that is cut off from its model can take minutes to notice that itself. */
const QUIET = 30_000
/** By then the news of the next try is here, if there was one. */
const LATE = 15_000

/** The time of the newest that is known of a session. Its conversation can have what was said last before its record has the time of that. @param turns as far as they were read */
export const newestOf = ({ updatedAt }: Pick<Session, 'updatedAt'>, turns: Turn[]): number => Math.max(updatedAt, newestIn(turns) ?? 0)

/** What came so shortly before an agent went on is what it was told, and the news of that was here first. */
const JUST_BEFORE = 10_000
/**
 * Since when nothing has come of an agent that is at work. That it is at work is heard at once, and what was said to it a few seconds
 * later, or the other way round. Until both are here, the newest can be from long before: from then it rested, or waited for its
 * owner, and that was no time in which nothing came. Whether something has come since it went on is told by the times that its own
 * computer gives alone, whose clock can be another. `wentOn`, `newestThen`: as `Opened` has them.
 */
export const quietSince = (newest: number, { wentOn, newestThen }: { wentOn: number; newestThen: number }): number => (
  newest > newestThen || wentOn - newest < JUST_BEFORE ? newest : wentOn
)

/** When the step was begun that a session is at, if what was read of its conversation has it. @param turns oldest first */
export function begunAt(turns: Turn[], doing: Doing | null | undefined): number | null {
  const last = turns.at(-1)?.steps.at(-1)
  return (last?.kind === 'calls' && last.calls.findLast(({ name, output }) => name === doing?.name && output === '')?.at) || null
}

/**
 * The step that a session is at that the server does not have, as nobody else tells that: the one at the end of its conversation that has not come to
 * anything yet; null for none. @param turns oldest first; null where that end is not read, and then nobody knows
 */
export function stepAtEnd(turns: Turn[] | null): Doing | null | undefined {
  if (!turns) return undefined
  const last = turns.at(-1)?.steps.at(-1)
  const call = last?.kind === 'calls' ? last.calls.findLast(({ output }) => output === '') : undefined
  return call ? { name: call.name, about: call.about } : null
}

/** Nothing for a session in which nothing goes on. `now`: the time it is, for since when it waits, or nothing has come. `doing`: undefined where nobody knows. */
export function nowLine(session: Pick<Session, 'agent' | 'state' | 'lastState' | 'doing' | 'mine' | 'owner' | 'preview' | 'updatedAt'>, now: number): NowLine | null {
  const { agent, state, lastState, doing, mine, owner, preview, updatedAt } = session
  if (state === 'waiting') return { kind: 'waiting', ...waitingLine({ agent, doing, mine, owner }, now) }
  if (lastState) return { kind: 'away', text: `没连上，${lastSeen(lastState)}`, note: `${mine ? '会话所在的' : `${owner} 的`}电脑关机、睡眠或者断网时会这样，连上后自动更新。` }
  if (!isAtWork(session)) return null
  // Only Claude Code notes that it waits. The files of another agent say no more than that a turn goes on.
  const mayWait = isClaude(agent) ? '' : `也可能停在等${mine ? '你' : ` ${owner} `}批准，这里看不出来。`
  if (doing) return { kind: 'running', text: activity(doing, false), note: mayWait }
  const trying = preview?.retry && tryingLine(session, preview.text, preview.retry, now)
  if (trying && now < trying.until) return trying.line
  if (doing === undefined || now - updatedAt < QUIET) return { kind: 'running', text: `${agent.name} 正在想`, note: mayWait }
  const look = mine ? '点“在 Orca 里打开”看一眼。' : `到 ${owner} 的电脑上看一眼。`
  return { kind: 'running', lasts: `已经 ${lasting(updatedAt, now)}`, text: '没有动静', note: `${trying?.is ? `刚才${trying.is}。` : ''}可能连不上模型，也可能在想。${mayWait}${look}` }
}

/** For an agent that does not get through and tries again by itself. `until`: from then on nobody knows whether it still does, or got through and thinks. */
function tryingLine({ agent, mine, owner }: Pick<Session, 'agent' | 'mine' | 'owner'>, said: string, { nth, most, until }: NonNullable<Preview['retry']>, now: number): { line: NowLine; is: string; until: number } {
  const { is, next } = whyNot({ why: noAnswerIn(said, now), owner: mine ? '' : owner }, now, { isTrying: true })
  const tries = `正在自己重试，第 ${nth} 次${most > 0 ? `，最多 ${most} 次` : ''}。`
  return { is, until: until + LATE, line: { kind: 'running', text: `${agent.name} ${is || '还没得到回答'}`, note: `${tries}${is ? `${next}。` : `它说：${said}`}` } }
}
