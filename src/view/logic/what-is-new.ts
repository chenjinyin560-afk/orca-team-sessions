/**
 * What came into a conversation while its reader was away. A session's records have the time of their own computer, and
 * keep it when they are uploaded anew: so the time of the newest one that was on screen tells what came after it.
 */
import type { Step } from '../../protocol'
import type { GivenTurn } from './conversation'

const timesOf = (step: Step): number[] => (step.kind === 'text' ? [step.at] : step.calls.map(({ at }) => at))

/**
 * The time of the newest thing in it; null where nothing was said. Not only that of the last turn: a session that goes on at
 * another computer has the time of that one from then on, whose clock can be behind.
 */
export function newestIn(turns: GivenTurn[]): number | null {
  let newest: number | null = null
  for (const turn of turns) for (const at of [turn.at, ...turn.steps.flatMap(timesOf)]) if (newest === null || at > newest) newest = at
  return newest
}

/** Where the line stands that says that what follows is new: over a turn, or within it, over what the agent answered. */
export type NewFrom = { turn: string; over: 'turn' | 'answer' }

/**
 * The first thing after `seen`. One's own words are not new to oneself, what the agent answered to them is. null: there
 * is nothing new, or it begins on an older page, which nobody can see from here.
 * @param turns all that was read, oldest first
 */
export function newFrom(turns: GivenTurn[], seen: number, isMine: (turn: GivenTurn) => boolean, hasOlder: boolean): NewFrom | null {
  for (const [nth, turn] of turns.entries()) {
    if (turn.at > seen && nth === 0 && hasOlder) return null
    if (turn.at > seen && !isMine(turn)) return { turn: turn.id, over: 'turn' }
    if (turn.steps.some((step) => step.kind === 'text' && step.at > seen)) return { turn: turn.id, over: 'answer' }
  }
  return null
}
