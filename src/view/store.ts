/**
 * Everything the panel knows, in one place. Facts are what was read from the worker, one copy of each: a session is one
 * record, and lists hold its key. The rest is where this person is in the panel. Nothing here is words about time.
 */
import type { Colleague, Computer, Failure, Filter, InChat, InstalledAgent, Job, LeftBehind, Model, OwnList, Shelf, Status, WorkspaceChoice } from '../protocol'
import type { Following } from '../feishu/project/protocol'
import type { Begun, Message, Sent } from './logic/outgoing'
import type { Records } from './logic/records'
import { NO_QUEUE, type QueueView } from './logic/queue'
import { NO_COPY, type LastCopy } from './logic/take-over-form'
import type { OpenMenu } from './menus/entries'
import { initialSettings, type SettingsState } from './settings/acts'
import type { Mark, Opened } from './opened'
import { FIRST_VIEW, type OwnView } from './logic/own-view'
import { initialLeft, type LeftState } from './orca-side/acts'
import { initialOwn, type OwnState } from './own'
import type { Places } from './places'
import { initialAgentDrafts, type AgentDraftsState } from './agent-drafts/state'
import type { Firsts } from './first-steps/acts'
import { initialCopies, type CopiesState } from './joining/copies'
import { initialAdding, type AddingState } from './computers/state'
import { initialCircle, type CircleState } from './session-circle/state'
import type { ShelfField } from './shelves/acts'
import type { Beside, PageId, Shown } from './shell/page'
import type { Named } from './unsent'

/**
 * Something that is read from the worker. `value` null: never read yet. `failure` beside a value: it could not be brought
 * up to date, and what was read before stays on screen. `isLast`: the value is what was read the last time that the panel was
 * open, or this was looked at, and nobody has said yet whether it is so still.
 */
export type Read<T> = { value: T | null; reading: boolean; failure: Failure | null; isLast?: true }
export const unread = <T>(): Read<T> => ({ value: null, reading: false, failure: null })
/** With what was read the last time, where nothing newer is there. */
export const withLast = <T>(read: Read<T>, value: T): Read<T> => (read.value === null && read.reading ? { ...read, value, isLast: true } : read)

/** Whose sessions 会话 lists: 我的, or 团队, which is all that is shared and that this person may see, their own among them. */
export type Tab = 'team' | 'mine'
/** The team's list as it is on screen. `isCut`: there may be older ones. `searched` and `narrowed`: what it was asked for with. `excerpts`: where they were found, by key. `shelves`: the team's groups, null where the server has none; `shelved`: what is in them. */
export type TeamList = { listed: string[]; active: string[]; isCut: boolean; searched: string; narrowed: Narrowing; excerpts: Record<string, string>; shelves: Shelf[] | null; shelved: string[] }
/** The sessions on a computer, by key; and what else was said of that list. */
export type OwnKeys = Omit<OwnList, 'sessions'> & { keys: string[] }
/** A session that is there again: what it is called now, and whether something can be written into it. `isInBox`: what was not sent is in its box again. */
export type Back = { id: string; title: string; canEdit: boolean; thread?: string; isInBox?: boolean }
/** What stands on top until it is read. `isBack`: the computer of a session is there again, and words for it wait, which is said over the team's list alone. `job`: the job whose end it tells, which the worker keeps until then. `prompt`: for an agent that may not have got it, to be copied; without a job, a command that this person has to run. `way`: what can be done about it at once, as to take it back. `gone`: the session that it says is not there any more, and what this person wrote into it that did not arrive, or, `half`, was not sent yet, see words-left.ts; `thread`: what it is known by under any id; `isStopped`: this person stopped sharing it here. `back`: since it is there again. `about`: what was on screen when it was said, where it speaks of just that: see said-here.ts. */
export type Notice = { id: number; tone: 'ok' | 'warn' | 'danger'; text: string; job?: string; prompt?: string; way?: { name: string; act(): void }; gone?: { id: string; words: Message[]; half?: string; thread?: string; isStopped?: true; back?: Back }; about?: string; isBack?: true }
/** `place`: the computer that is to be disconnected. */
export type Dialog = { kind: 'page'; page: PageId; name: string; about?: unknown } | { kind: 'share'; key: string; isStopping?: true } | { kind: 'takeOver'; key: string } | { kind: 'disconnect'; place: string } | { kind: 'removeShelf'; id: string }
/** Which of the filters next to the search box are set; the words searched for are apart from them. */
export type Narrowing = Pick<Filter, 'ownerId' | 'project' | 'agent'>

export type State = {
  /** What waits for this person at the server, and what waits in the box. */
  circle: CircleState
  /** What agents wrote down for this person to send. */
  agentDrafts: AgentDraftsState
  /** The time it is, for words like “3 分钟前”; it moves on by itself. */
  now: number
  status: Read<Status>
  /** What the join form holds, and how joining went. `pasted`: what was put into the one field for all; `isApart`: the address and the code are asked for each by itself. `whose`: see `Filled` in logic/invitation.ts. */
  join: { pasted: string; isApart: boolean; server: string; reach: 'asking' | 'ok' | { text: string } | null; name: string; code: string; whose: { id: string; name: string } | null; connect: boolean; busy: boolean; failure: Failure | null }

  /** The page that was chosen by the tabs on top; `pageIn` in shell/pages.ts says which is on screen. */
  page: Shown
  tab: Tab
  /** Which part of each other page was chosen by its switch. */
  halves: Partial<Record<PageId, string>>
  /** What a page has open beside the lists: the last one is on screen, and closing it leads back to the one before. A session that is open lies over it. */
  beside: Beside[]
  /** The page from which one got to where that belongs which is open now, and comes back to once it is closed. */
  cameFrom: Shown | null
  /** What each page keeps for itself; nobody else looks into it. */
  pageStates: Partial<Record<PageId, object>>
  inSettings: boolean
  scrolled: Places
  /** How wide the lists are beside an open session, in pixels, once somebody has changed that. */
  listWidth: number | null
  /** This person asked for what is on screen to be read anew, and it is not there yet. What the panel reads by itself is not told of. */
  refreshing: boolean
  /** The key of the session on the other side. */
  open: string | null
  /** What was read of that session, and where its reader is in it. */
  opened: Opened | null
  /** What waits to get into that session. */
  queue: QueueView
  /** For each session that this person looked at, how new what they saw was; by its key. See news.ts. */
  seen: Record<string, number>
  /** What was typed into sessions and not sent, by what the server calls each session. */
  drafts: Record<string, string>
  /** What those sessions are called and known by, for whoever cannot see one any more. */
  named: Record<string, Named>
  /** The messages whose words are in the box again, by the same. As long as the words are the same, it is still that message. */
  takenBack: Record<string, Message>
  /** The messages from here that the worker is not known to have, and those that are in their session and that its conversation did not show yet. */
  begun: Begun[]
  sent: Sent[]
  /** The sessions of which Orca did not take what is written there: it is gone with this panel. */
  notKept: string[]
  /** What the server called the last ones of their own that this person stopped sharing here, see off-server.ts. */
  stoppedHere: string[]
  /** Up to where the sessions were read that were opened last, by key; the last one is the one opened last. */
  marks: Record<string, Mark>
  dialog: Dialog | null
  menu: OpenMenu | null

  records: Records
  people: Colleague[]
  projects: string[]
  team: Read<TeamList>
  /** The server was asked for that a while ago, and has not answered. */
  isServerSlow: boolean
  /** What is in the search box; it is searched for once the typing stops. */
  typed: string
  /** The words the list is asked for now; the list on screen may still be the one from before. */
  search: string
  narrowing: Narrowing
  /** How many sessions the list asks for. */
  limit: number
  /** Asking for more of them: going on, or why it did not work. */
  older: { reading: boolean; failure: Failure | null }
  /** Whether the running sessions beyond the first few are shown. */
  allRunning: boolean
  /** Those of the team's groups whose sessions this person has folded away, and the field in which one of them, or a session, gets its name. */
  foldedShelves: string[]
  shelfField: ShelfField | null

  computers: Read<Computer[]>
  /** One that is being added, or gets a name. */
  computersMore: AddingState
  /** The sessions on each of them, by its place, as far as it was asked for them. */
  mine: Record<string, Read<OwnKeys>>
  /** The iterations of Feishu's that some of them follow, as far as that was read. */
  following: Following[]
  /** What this person chose to see of them, and how many rows at most. */
  ownView: OwnView
  own: OwnState
  /** Where a session could be continued, as it was read for the dialog that asks. */
  workspaces: Read<WorkspaceChoice[]>
  /** The agents that Orca can start in one of them, as they were read for the same dialog. */
  agents: Read<InstalledAgent[]> & { workspaceId: string | null }
  /** The models that an agent can be started with in a workspace, by `<agent> <workspace>`, as far as somebody looked. */
  models: Record<string, Read<Model[]>>
  /** What does not come along when somebody goes on with a session, by its id; null where nobody can say. */
  leftBehind: Record<string, LeftBehind | null>
  /** The keys of the sessions that Orca is bringing to the front. */
  showing: string[]
  /** Why Orca did not, by key, of those whose rows in 我的 say it. */
  notShown: Record<string, Failure>
  /** What there is to know, by key, of those that were opened: that they are in a chat, or why they are not. */
  inChats: Record<string, InChat>
  /** What a copy of a session went on with the last time. */
  lastCopy: LastCopy

  settings: SettingsState
  /** Another copy of this plugin in the same Orca. */
  copies: CopiesState
  /** Whether this person has done anything here yet: see first-steps/. */
  firsts: Firsts
  /** Whether the team's sessions stand on the left of Orca as well. */
  left: LeftState

  jobs: Job[]
  notices: Notice[]
}

export const PAGE = 40

export function initialState(now: number): State {
  return {
    circle: initialCircle(), agentDrafts: initialAgentDrafts(), now, status: unread(), join: { pasted: '', isApart: false, server: '', reach: null, name: '', code: '', whose: null, connect: true, busy: false, failure: null },
    page: 'sessions', tab: 'mine', halves: {}, beside: [], cameFrom: null, pageStates: {}, inSettings: false, scrolled: {}, listWidth: null, refreshing: false, open: null, opened: null, queue: NO_QUEUE, seen: {}, drafts: {}, named: {}, takenBack: {}, begun: [], sent: [], notKept: [], stoppedHere: [], marks: {}, dialog: null, menu: null,
    records: {}, people: [], projects: [], team: unread(), isServerSlow: false, typed: '', search: '', narrowing: {}, limit: PAGE,
    older: { reading: false, failure: null }, allRunning: false, foldedShelves: [], shelfField: null,
    computers: unread(), computersMore: initialAdding(), mine: {}, following: [], ownView: FIRST_VIEW, own: initialOwn(), workspaces: unread(), agents: { ...unread(), workspaceId: null }, models: {}, leftBehind: {}, lastCopy: NO_COPY, showing: [], notShown: {}, inChats: {},
    settings: initialSettings(), copies: initialCopies(), firsts: 'unknown', left: initialLeft(),
    jobs: [], notices: []
  }
}

export type Store = {
  get(): State
  set(change: Partial<State> | ((now: State) => Partial<State>)): void
  /** `listener` is called after every change. */
  watch(listener: () => void): () => void
}

export function createStore(initial: State): Store {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set(change) {
      state = { ...state, ...(typeof change === 'function' ? change(state) : change) }
      for (const listener of [...listeners]) listener()
    },
    watch(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
