/**
 * 待办: what waits for this person, and nothing else: what a colleague has shared with them, what an agent wrote and they
 * have not sent, and for administrators what was found at night. The owner said on 12-24 that there is no more in it. Each
 * kind is a line in `KINDS`; where its rows come from is known by its part of the panel alone.
 */
import type { App } from '../acts'
import { agentDraftRows } from '../agent-drafts/rows'
import type { Failure } from '../../protocol'
import type { MenuItem } from '../parts/pop'
import { saidOr } from '../parts/safe'
import type { Read } from '../store'
import { sharedRows } from '../session-circle/rows'
import type { Child } from '../lib/preact-htm.mjs'
import { Chat, Moon, Pen } from '../parts/icons'

/** `going`: what its button says while it is busy, where nothing is sent. `rests`: of one that cannot be taken back: after the row was changed, or has moved, it cannot be pressed for a moment, and says this after a change. `isMain`: most will press it. */
export type TodoAct = { name: string; act(): void; isMain?: boolean; isBusy?: boolean; going?: string; rests?: string }
/** One thing to do. It goes once it is done: its part does not hand it in any more. */
export type TodoRow = {
  /** The same from one time to the next, and nobody else's; of one that is opened beside 待办, what that is known by there, a session by its key. */
  id: string
  /** All of the width is for it: what happened, in one sentence. */
  title: string
  /** Under it, in grey: whose, and where it goes. */
  sub?: string
  /** Since when. */
  at?: number
  /** All that a press sends, where that is little enough to be read here. */
  words?: string
  /** What is out of the ordinary with it. */
  note?: string
  /** Who it is from, in front of it; without one, the sign of its kind stands there. */
  lead?: Child
  act: TodoAct
  /** Behind its ⋯; without any there is none. */
  more?: MenuItem[]
  /** A press on the row. */
  open(): void
}

/** The page of 知识, for administrators: only they have anything to do about what was found; null for anybody else. */
const foundIn = ({ state, acts }: App): Read<unknown> | null => (state.status.value?.me?.isAdmin && acts.pagesNow().some(({ id }) => id === 'knowledge') ? (state.pageStates.knowledge as { page?: Read<unknown> } | undefined)?.page ?? { value: null, reading: false, failure: null } : null)

type Kind = {
  name: string
  Sign: () => unknown
  rows(app: App): TodoRow[]
  /** Why they are not known, or not as they are now. */
  failure(app: App): Failure | null
  /** Nobody has said yet whether there are any, not even the last time. */
  isUnheard?(app: App): boolean
}

/** In the order in which they stand there. */
const KINDS: Kind[] = [
  { name: '同事共享给你', Sign: Chat, rows: sharedRows, failure: ({ state }) => state.circle.unread, isUnheard: ({ state }) => !state.circle.isInboxKnown },
  { name: 'AI 写好的草稿', Sign: Pen, rows: agentDraftRows, failure: ({ state }) => state.agentDrafts.unread },
  { name: '每晚整理出新知识', Sign: Moon, rows: (app) => app.acts.pagesNow().flatMap((page) => page.todo(app)), failure: (app) => foundIn(app)?.failure ?? null, isUnheard: (app) => foundIn(app)?.value === null }
]

export type Listed = TodoRow & Pick<Kind, 'name' | 'Sign'>
export const rowsFor = (app: App): Listed[] => KINDS.flatMap(({ name, Sign, rows }) => saidOr(app, name, () => rows(app), []).map((row) => ({ ...row, name, Sign })))
/** Whether there is something of a kind nobody knows yet: it is being read for the first time. */
export const isUnheard = (app: App): boolean => KINDS.some((kind) => kind.isUnheard?.(app))
/** The kinds of which nobody knows now what there is. */
export const notRead = (app: App): { name: string; failure: Failure }[] => KINDS.flatMap(({ name, failure }) => {
  const why = failure(app)
  return why ? [{ name, failure: why }] : []
})
