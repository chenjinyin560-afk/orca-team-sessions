/** What the panel knows of Feishu Project: what was read, and where this person is in it. */
import type { Account, Ask, Comments, DefectPage, DefectRef, Defects, HistoryLine, InIteration, Iterations, Move, Moved, Moves, News, Spaces, Todo, Told, Unsent } from '../../../feishu/project/protocol'
import type { Failure } from '../../../protocol'
import { unread, type Read } from '../../store'

/** Which defects of an iteration are listed: those that somebody still has to do something about, of those the ones that wait for this person, those of which nobody has done anything for a day, or all. */
export type Which = 'open' | 'mine' | 'stuck' | 'all'
export type By = 'state' | 'waits' | 'severity'
export type ListView = { which: Which; by: By; find: string; isNarrowing: boolean; shown: number }

/** 改状态 as it goes: `asked`: what the status that was chosen wants to know, and what was filled in, by its key. */
export type Moving = { ref: DefectRef; isAll: boolean } & (
  | { step: 'reading' }
  | { step: 'choose'; moves: Moves }
  | { step: 'fill'; moves: Moves; move: Move; asks: Ask[]; filled: Record<string, string> }
  | { step: 'doing'; moves: Moves; move: Move }
  | { step: 'ended'; moves: Moves; move: Move; how: Exclude<Moved, { outcome: 'moved' }> }
  | { step: 'failed'; failure: Failure }
)
/** The defect that is open beside the lists. `history`: null until somebody asks for it. */
export type OpenDefect = { ref: DefectRef; page: Read<DefectPage>; comments: Read<Comments>; history: Read<HistoryLine[]> | null }
/** 有变化时，告诉谁 of one iteration, as it is open beside the lists. */
export type OpenTold = InIteration & { told: Read<Told> }

export type ProjectState = {
  account: Read<Account>
  spaces: Read<Spaces>
  iterations: Read<Iterations>
  /** The one whose defects are listed; null: the iterations are. */
  iteration: (InIteration & { name: string }) | null
  defects: Read<Defects>
  view: ListView
  /** The groups of which only the head is shown; those that are over are folded until somebody opens them. */
  folded: Record<string, boolean>
  open: OpenDefect | null
  /** What was written on each defect and not sent, by its number: the worker keeps it until it is in Feishu. */
  unsent: Record<string, Unsent>
  /** Why a comment was not written, by the number of the defect. `removed`: so much in it looks like a password; `clean`: it without that. The box has it as it was written. */
  notSaid: Record<string, { failure: Failure } | { removed: number; clean: string }>
  moving: Moving | null
  told: OpenTold | null
  todo: Read<Todo>
  news: News[]
  /** The line that says that Feishu could not be read, see not-read.ts. `isClosed`: somebody closed it. `isOpen`: with what is known of why. `isOver`: it says that it works again. */
  notRead: { isClosed: boolean; isOpen: boolean; isOver: boolean }
  /** What was pressed and is not over yet, by a name of its own. */
  doing: string[]
  /** 新建 is open over the defects of the iteration. */
  isMaking: boolean
}

export const SHOWN = 60
export const NOTHING_SAID: ProjectState['notRead'] = { isClosed: false, isOpen: false, isOver: false }
export const FIRST_VIEW: ListView = { which: 'open', by: 'state', find: '', isNarrowing: false, shown: SHOWN }

export const initial: ProjectState = {
  account: unread(), spaces: unread(), iterations: unread(), iteration: null, defects: unread(), view: FIRST_VIEW, folded: {}, open: null, unsent: {}, notSaid: {}, moving: null, told: null,
  todo: unread(), news: [], notRead: NOTHING_SAID, doing: [], isMaking: false
}

const NOTHING: Unsent = { text: '', mentions: [], pictures: [], addition: '' }
export const unsentOn = ({ unsent }: ProjectState, number: string): Unsent => unsent[number] ?? NOTHING

export const refOf = (id: string): DefectRef => {
  const [space, number] = id.split('/')
  return { space, number }
}
export const idOf = ({ space, number }: DefectRef): string => `${space}/${number}`

/** Whether defects can be read now. Not known yet counts as yes: what comes first says otherwise soon enough. */
export const isSignedIn = ({ account }: ProjectState): boolean => account.value === null || account.value.is === 'in' || account.value.is === 'unreachable'
/** The login that goes on, as far as Feishu can say now: what is open is read anew for another one. null: nobody has said yet, and until then nothing is read, as it would be read twice. */
export const whoIsIn = ({ account: { value, failure } }: ProjectState): string | null => (value?.is === 'in' ? value.login : value === null && failure === null ? null : '')
/** Feishu cannot be reached: what was read before stays, and nothing can be changed. */
export const isAway = ({ account, defects, open }: ProjectState): boolean => (
  account.value?.is === 'unreachable' || defects.failure?.kind === 'no_feishu' || open?.page.failure?.kind === 'no_feishu'
)
