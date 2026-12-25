/** What the pages 飞书 and 技能 still hand in, which nothing shows since 12-24 (todo/rows.ts): it goes with these pages' own. */
import type { Agent } from '../../protocol'

/**
 * How urgent, the most urgent first. `fatal`: a defect that stops others from working. `approve`: this person's agent stands
 * still until they allow a step or answer. `returned`: something of theirs came back. `quota`: an account is nearly used up.
 * `asked`: a colleague asks them for something, as to write into a session or to take one over. `colleague`: somebody waits
 * for them. `other`: anything else, as a defect that was given to them. `knowledge`: a piece of knowledge to agree to.
 */
export const URGENCIES = ['fatal', 'approve', 'returned', 'quota', 'asked', 'colleague', 'other', 'knowledge', 'result', 'update'] as const // the last two are what pages say of what is only told
export type Urgency = typeof URGENCIES[number]

/**
 * `isMain`: the one that most will press. `isBusy`: it was pressed, and goes on. `rests`: of one that cannot be taken back:
 * after the row was changed, or has moved, it cannot be pressed for a moment, and says this after a change.
 */
export type RowAct = { name: string; act(): void; isMain?: boolean; isBusy?: boolean; rests?: string }
/** One thing to do. It goes once it is done: its part does not hand it in any more. */
export type Row = {
  /** The same from one time to the next, and nobody else's: beginning with the name of its part. */
  id: string
  urgency: Urgency
  /** What it is about: 'defect 5012345', `session <key>`. */
  about?: string
  /** Whose picture stands in front; without a person, the mark of the agent; without either, a bell. */
  who?: { id: string; name: string }
  agent?: Agent
  /** Since when, in milliseconds; or a few words that stand there instead, as 还剩 18%. */
  at?: number | string
  /** A whole sentence. After somebody's name, which stands in front of it, it says what they did: 退回了 #0001 …. */
  text: string
  /** What was said, or what else there is to know, in small letters. */
  quote?: string
  /** What an agent wants to run, as it is. */
  code?: string
  /** What can be done at once; one alone stands on the right. Anything else is done where `open` leads to. */
  acts: [] | [RowAct] | [RowAct, RowAct]
  /** A press on the row. */
  open?(): void
  /** Of pages that tell of something there is nothing to do about. */
  isNews?: boolean
  known?(): void
}
