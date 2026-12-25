/** What the page 知识 and its worker say to each other; and what an agent of this person's asks for by `team know`. */
import type { Heading, Standard } from '../../host/knowledge/standard.mjs'
import type { Agent, Answer, Person } from '../protocol'

/** Where something was said. `sessionId`: null where this person may not go there, or not any more. */
export type Place = { sessionId: string | null; seq: number; quote: string; title: string; agent: Agent | null }
/** `do`: what to do. `kind`: one of those that the team's standard names. `repository`: '' for the whole team. */
export type Fields = { when: string; do: string; good: string; repository: string; kind: string }
/** The three that an administrator can put into other words. */
export type Texts = Pick<Fields, 'when' | 'do' | 'good'>
/** `on`: agents find it. `no`: taken out. `rev`: which writing of it this is; whoever changes it says which they had before them. `by`, `at`: who published it as it is now. */
export type Entry = Fields & { id: number; rev: number; state: 'on' | 'no'; sure: 'high' | 'middle' | null; by: Person; at: number; places: Place[] }
/** One writing of an entry, as it read from then on; by its `id` one goes back to it. */
export type EntryChange = { id: number; version: number; at: number; userId: string; name: string; words: string; state: Entry['state']; when: string; do: string; good: string }
/** `usedBy`: the shared sessions in which an agent says that it went by it, the last one first; only those that this person may open. */
export type EntryDetail = Entry & { usedBy: Pick<Place, 'sessionId' | 'title' | 'agent'>[]; history: EntryChange[] }
/**
 * One difference between the knowledge as it is and as the agents would have it, who went through the sessions. `isOutdated`: somebody has changed the entry since. `entries`: those
 * that it is about; of several that become one, the first stays. `until`: nobody has decided about it by then, and it goes.
 * `editedBy`, which administrator has put it right since. `lacks`: what the sessions did not say and an administrator has to fill in: it cannot be published before. `seal`: whoever decides about it gives this back, so that what they decide about is what they have seen.
 */
export type Proposal = Partial<Fields> & {
  id: number; at: number; until: number; isOutdated: boolean; runId: number; what: 'new' | 'change' | 'merge' | 'out'; entries: number[]; sure: 'high' | 'middle' | null; why: string; lacks: string[]; places: Place[]
  editedBy: string | null; seal: string
}
export type Version = { id: number; at: number; userId: string; name: string; words: string }
/** So many at a time, the newest first. */
export type Versions = { versions: Version[]; hasMore: boolean }
/** A line of the skill that is new, or gone. */
export type SkillLine = { how: 'in' | 'out'; line: string }
/** `version`: 0 while there is none. `draft`: for administrators, the seal of how an agent would have it from now on, which is published with what was found; '' where nothing of the kind waits. */
export type SkillShown = { version: number; draft: string }
/**
 * What comes of publishing just these, `ids`: which version of the skill, null where that stays as it is, and what is different in it. `hasWords`: also by what
 * an agent has written, and `why`. `seal`: given back with the press.
 */
export type Coming = { ids: number[]; version: number | null; lines: SkillLine[]; hasWords: boolean; why: string; seal: string }

/** `yuan`: missing in what was used before there was an agent that is paid so. */
export type Spent = { input: number; output: number; cached: number; dollars: number; yuan?: number }
/**
 * One time that agents went through the sessions. `partly`: of how many only the beginning was read, as they are long; the rest is read the next time. `left`: how many they did not get to; `unread`: those among them that they were given and did not read, and why.
 * `notOpen`: why nothing of what they wrote is to be seen any more. `count`: how much they found, also of one that did not come to its end. `spent` grows while it goes on.
 */
export type Run = {
  id: number; state: 'waiting' | 'running' | 'done' | 'failed' | 'halted'; askedAt: number; beganAt: number | null; endedAt: number | null; agent: Agent; model: string
  read: number; partly: number; left: number; notOpen: string; unread: { title: string; why: string }[]; note: string; why: string; count: number; spent: Spent | null; step: string; progress: { read: number; unread: number; all: number } | null
}
/** The agent that is connected to the team server. `unit`: in what it is counted what it uses. `isPlan`: with an account that is paid by the month. `by`, `at`: who connected it, and when it was tried last. */
export type ServerAgent = { kind: string; name: string; state: 'untried' | 'ok' | 'failed'; unit: 'dollars' | 'yuan' | 'tokens'; isPlan: boolean; by: Person; at: number | null }
export type Night = {
  isOn: boolean; at: string; monthly: { dollars: number; yuan: number; tokens: number }; agent: ServerAgent | null; now: Run | null; last: Run | null
  /** In the unit of the agent, tokens in millions. */
  month: { spent: number; isOver: boolean }
  admins: string[]
}
/** `groups`: the entries by what they are about. `version`: the one that holds now. `skill`: null while the block for skills is turned off. */
export type KnowledgePage = { entries: Entry[]; groups: { name: string; repository: string; ids: number[] }[]; proposals: Proposal[]; version: Version | null; repositories: string[]; skill: SkillShown | null; night: Night }

/** What administrators see of the agent on the server. Nothing in it tells what it signs in with. `busy.link`, `code`: to be opened and agreed to. `megabytes`, `minutes`: how much of a program was downloaded by now, and how long that has taken. `whyNot`: why this server cannot run it at all. `size`: how much room its program takes, where that is much. `isExact`: no other version than `installs` will do. A server of before says none of the three. */
export type AgentSetup = {
  hasRoom: boolean; failed: string
  busy: { what: 'installing' | 'signing' | 'trying'; kind: string; link?: string; code?: string; until?: number; megabytes?: number; minutes?: number } | null
  now: { way: string; why: string; version: string; triedAt: number | null } | null
  kinds: {
    kind: string; name: string; isAdvised: boolean; about: string; installs: string; isExact?: boolean; size?: string; whyNot?: string; models: { id: string; name: string }[]; isLooking: boolean
    program: { version: string; isOurs: boolean; isEnough: boolean } | null; ways: { id: string; name: string; about: string; hint: string; isLink: boolean }[]
  }[]
}

/** The one for all repositories, and what single ones add to it. */
export type StandardPage = { standard: Standard; additions: { repository: string; text: string }[]; headings: { id: Heading; name: string; about: string }[] }
/** `nth`: which version it made of that one. */
export type StandardChange = { id: number; nth: number; at: number; userId: string; name: string; words: string; before: string; after: string }
/** So many at a time, the newest first. */
export type StandardHistory = { changes: StandardChange[]; hasMore: boolean }

export type ReadSession = { id: string; title: string; agent: Agent; isRead: boolean }
/** What somebody presses. `rev`: the entry as they had it before them; when somebody else has changed it since, it is not done. All but the standard, and whether their own sessions are read, administrators decide. */
export type Deed =
  | { do: 'edit'; id: number; fields: Texts; rev: number }
  | { do: 'withdraw'; id: number }
  /** This one alone is again as it was written then: `to`, the `id` of an `EntryChange`. */
  | { do: 'back'; id: number; to: number; rev: number }
  /** What was found at night, as far as it is ticked: `seen`, the seal of each; `skill`, that of what comes of it. */
  | { do: 'publish'; seen: Record<number, string>; skill: string }
  /** Other words on something found, which are published with it. */
  | { do: 'putRight'; id: number; fields: Texts; seal: string }
  | { do: 'leave'; id: number }
  | { do: 'leaveAll'; seen: Record<number, string>; draft: string }
  | { do: 'undo'; undo: string }
  /** 0: to before there was any. */
  | { do: 'goBack'; version: number }
  /** One section, or all that a repository adds (`section` is null then). `was`: what stood there when this person began. */
  | { do: 'saveStandard'; repository: string; section: Heading | null; text: string; was: string }
  /** 0: to the first one. */
  | { do: 'standardBack'; repository: string; id: number }
  | { do: 'night'; change: Partial<{ isOn: boolean; monthlyDollars: number; monthlyYuan: number; monthlyTokens: number }> }
  | { do: 'start' | 'halt' }
  | { do: 'read'; sessionId: string; isRead: boolean }
/** `undo`: by this it is taken back; null where there is nothing to take back. `version`: of the skill, where a new one came of it. */
export type Done = { undo?: string | null; count?: number; version?: number }

/** What an administrator does about the agent on the server. `secret` goes to the server and nowhere else, and is never given back. */
export type AgentDeed = { do: 'install'; kind: string } | { do: 'connect'; kind: string; way: string; secret?: string } | { do: 'try' | 'cancel' | 'disconnect' }

/** An entry as an agent gets it. `note`: what to look out for. */
export type FoundEntry = Pick<Entry, 'id' | 'kind' | 'when' | 'do' | 'good' | 'repository'> & { note: string }
declare module 'orca' {
  interface PluginRequests {
    'knowledge.page': { output: Answer<KnowledgePage> }
    'knowledge.entry': { input: { id: number }; output: Answer<EntryDetail> }
    /** For administrators, before they publish. */
    'knowledge.coming': { input: { ids: number[] }; output: Answer<Coming> }
    /** The newest first, so many at a time. `before`: only those that are older than this one; 0 for the newest. */
    'knowledge.versions': { input: { before: number }; output: Answer<Versions> }
    'knowledge.standard': { output: Answer<StandardPage> }
    'knowledge.standardHistory': { input: { repository: string; before: number }; output: Answer<StandardHistory> }
    'knowledge.reading': { output: Answer<ReadSession[]> }
    /** Whether one of this person's own sessions may be read at night, shared with whom ever it is. */
    'knowledge.isRead': { input: { sessionId: string }; output: Answer<boolean> }
    'knowledge.agent': { output: Answer<AgentSetup> }
    /** By a press on the panel alone. */
    'knowledge.do': { input: Deed; output: Answer<Done> }
    'knowledge.connect': { input: AgentDeed; output: Answer<null> }

    /** Has the copy put onto the computer of this Orca, in which an agent there looks something up. */
    'knowledge.takeCopy': { output: Answer<null> }
    /** Those that were found in the copy on a computer, as they are now. */
    'knowledge.fetch': { input: { ids: number[] }; output: Answer<{ found: FoundEntry[] }> }
    'knowledge.show': { input: { id: number }; output: Answer<{ found: FoundEntry[] }> }
  }
}
