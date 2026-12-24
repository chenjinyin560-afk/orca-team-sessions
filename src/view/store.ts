/**
 * Everything the panel knows, in one place. Facts are what was read from the worker, one copy of each: a session is one
 * record, and lists hold its key. The rest is where this person is in the panel. Nothing here is words about time.
 */
import type { Colleague, Computer, Failure, Filter, InChat, InstalledAgent, Job, OwnList, Status, Way, WorkspaceChoice } from '../protocol'
import type { Records } from './logic/records'
import type { OpenMenu } from './menus/entries'
import { initialSettings, type SettingsState } from './settings-acts'
import type { Opened } from './opened'

/**
 * Something that is read from the worker. `value` null: never read yet. `failure` beside a value: it could not be brought
 * up to date, and what was read before stays on screen.
 */
export type Read<T> = { value: T | null; reading: boolean; failure: Failure | null }
export const unread = <T>(): Read<T> => ({ value: null, reading: false, failure: null })

export type Tab = 'team' | 'mine'
/** The team's list as it is on screen. `searched`: the words it was searched for. `excerpts`: where they were found, by key. */
export type TeamList = { listed: string[]; active: string[]; searched: string; excerpts: Record<string, string> }
/** The sessions on the computer that is chosen, by key; and what else was said of that list. */
export type OwnKeys = Omit<OwnList, 'sessions'> & { keys: string[] }
/** What stands on top until it is read. `job`: the job whose end it tells, which the worker keeps until then. `prompt`: for an agent that may not have got it, to be copied. */
export type Notice = { id: number; tone: 'ok' | 'warn' | 'danger'; text: string; job?: string; prompt?: string }
/** `toStop`: 共享 opens at the question that is asked before a session stops being shared. `place`: the computer that is to be disconnected. */
export type Dialog = { kind: 'people' } | { kind: 'share' | 'takeOver'; key: string; toStop?: true } | { kind: 'disconnect'; place: string }
/** Which of the filters next to the search box are set; the words searched for are apart from them. */
export type Narrowing = Pick<Filter, 'ownerId' | 'project' | 'running' | 'everyones'>

export type State = {
  /** The time it is, for words like “3 分钟前”; it moves on by itself. */
  now: number
  status: Read<Status>
  /** What the join form holds, and how joining went. */
  join: { server: string; name: string; code: string; connect: boolean; busy: boolean; failure: Failure | null }

  tab: Tab
  inSettings: boolean
  /** The key of the session on the other side. */
  open: string | null
  /** What was read of that session, and where its reader is in it. */
  opened: Opened | null
  /** What was typed into sessions and not sent, by what the server calls each session. */
  drafts: Record<string, string>
  dialog: Dialog | null
  menu: OpenMenu | null

  records: Records
  people: Colleague[]
  projects: string[]
  team: Read<TeamList>
  /** What is in the search box; it is searched for on Enter. */
  typed: string
  /** The words the list is asked for now; the list on screen may still be the one from before. */
  search: string
  narrowing: Narrowing
  /** Whether the row of filters is open. */
  isNarrowing: boolean
  /** How many sessions the list asks for. */
  limit: number
  /** Asking for more of them: going on, or why it did not work. */
  older: { reading: boolean; failure: Failure | null }
  /** Whether the running sessions beyond the first few are shown. */
  allRunning: boolean

  computers: Read<Computer[]>
  /** The place of the computer whose sessions are listed. */
  computer: string | null
  mine: Read<OwnKeys>
  /** Whether the sessions that were not used for long are shown. */
  olderOwn: boolean
  /** Whether those that Orca's bots ran are. */
  botRuns: boolean
  /** Where a session could be continued, as it was read for the dialog that asks. */
  workspaces: Read<WorkspaceChoice[]>
  /** The agents that Orca can start in one of them, as they were read for the same dialog. */
  agents: Read<InstalledAgent[]> & { workspaceId: string | null }
  /** The keys of the sessions that Orca is bringing to the front. */
  showing: string[]
  /** Why Orca did not, by key, of those whose rows in 我的 say it. */
  notShown: Record<string, Failure>
  /** What there is to know, by key, of those that were opened: that they are in a chat, or why they are not. */
  inChats: Record<string, InChat>
  /** The keys of the sessions whose folders are being added to Orca; and why one was not, by key. */
  adding: string[]
  notAdded: Record<string, Failure>
  /** What a closed session is opened in, as this person has it: only what there is no chat for goes on in a terminal then, or nothing in a chat. */
  opensIn: Way

  settings: SettingsState

  jobs: Job[]
  notices: Notice[]
}

export const PAGE = 40

export function initialState(now: number): State {
  return {
    now, status: unread(), join: { server: '', name: '', code: '', connect: true, busy: false, failure: null },
    tab: 'team', inSettings: false, open: null, opened: null, drafts: {}, dialog: null, menu: null,
    records: {}, people: [], projects: [], team: unread(), typed: '', search: '', narrowing: {}, isNarrowing: false, limit: PAGE,
    older: { reading: false, failure: null }, allRunning: false,
    computers: unread(), computer: null, mine: unread(), olderOwn: false, botRuns: false, workspaces: unread(), agents: { ...unread(), workspaceId: null }, showing: [], notShown: {}, inChats: {}, adding: [], notAdded: {}, opensIn: 'chat',
    settings: initialSettings(),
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
