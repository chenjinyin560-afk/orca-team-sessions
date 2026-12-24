/**
 * 待办: the one list with all that waits for this person, the most urgent first. Each part of the panel hands in rows and
 * nothing else; how they are put, how many are shown and how they look is here and in todo-list.ts. A page hands them in as
 * `rows` of its description (page.ts); what is about sessions has a line in `ROWS`.
 */
import type { Agent } from '../../protocol'
import type { App } from '../acts'
import { accountRows } from '../accounts/rows'
import { dayOf } from '../logic/time'
import { agentDraftRows } from '../agent-drafts/rows'
import { boxRows, circleRows, leftRows, passRows } from '../session-circle/rows'
import type { State } from '../store'
import { waitingRows } from './waiting-rows'

/**
 * How urgent, the most urgent first. `fatal`: a defect that stops others from working. `approve`: this person's agent stands
 * still until they allow a step or answer. `returned`: something of theirs came back. `quota`: an account is nearly used up.
 * `asked`: a colleague asks them for something, as to write into a session or to take one over. `colleague`: somebody waits
 * for them. `other`: anything else, as a defect that was given to them. `knowledge`: a piece of knowledge to agree to.
 * Nothing is to be done about the last two, so that they are only told (see `isNews`). `result`: what they waited for is
 * there. `update`: a newer version of a skill.
 */
export const URGENCIES = ['fatal', 'approve', 'returned', 'quota', 'asked', 'colleague', 'other', 'knowledge', 'result', 'update'] as const
export type Urgency = typeof URGENCIES[number]
const NEWS: Urgency[] = ['result', 'update']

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
  /** What it is about, where another part may have a row about the same: 'defect 5012345', `session <key>`. Of those only the most urgent one is shown. */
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
  /** Nothing is to be done about it: it is told, folded away under the others, and does not count. `known`: it was read. */
  isNews?: boolean
  known?(): void
}
/** A few words under the list that lead to more of the kind, which is not urgent: 另有 3 张缺陷等你，不急. */
export type Tail = { id: string; text: string; act(): void }

/** What there is to do about sessions; one line for each kind of thing. */
const ROWS: ((app: App) => Row[])[] = [agentDraftRows, waitingRows, circleRows, passRows, leftRows, boxRows, accountRows]

/** By what a row is known that was put aside. When something new happens with the same thing, it is there again. */
export const asideOf = ({ id, at }: Row): string => (typeof at === 'number' ? `${id} ${at}` : id)
/** `aside`: when each row was put aside. It is there again from the next day on. */
const isAside = (row: Row, { aside, now }: Pick<State, 'aside' | 'now'>): boolean => {
  const since = aside[asideOf(row)]
  return since !== undefined && dayOf(since, now) === '今天'
}

/** Of rows as urgent as each other, those of one part stay as it gave them. */
export function rowsFor(app: App): { rows: Row[]; news: Row[]; tails: Tail[] } {
  const pages = app.acts.pagesNow()
  const given = [...ROWS.flatMap((rows) => rows(app)), ...pages.flatMap((page) => page.rows(app))]
    .toSorted((a, b) => URGENCIES.indexOf(a.urgency) - URGENCIES.indexOf(b.urgency))
  const all = given.filter((row, nth) => row.about === undefined || given.findIndex(({ about }) => about === row.about) === nth).filter((row) => !isAside(row, app.state))
  const isTold = (row: Row) => row.isNews ?? NEWS.includes(row.urgency)
  return { rows: all.filter((row) => !isTold(row)), news: all.filter(isTold), tails: pages.flatMap((page) => page.tails(app)) }
}
