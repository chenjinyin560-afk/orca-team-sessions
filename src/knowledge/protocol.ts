/** What the page 知识 and its worker say to each other; and what an agent of this person's asks for by `team know`. */
import type { Heading, Standard } from '../../host/knowledge/standard.mjs'
import type { Agent, Answer, Person } from '../protocol'

/** Where something was said. `sessionId`: null where this person may not go there, or not any more. */
export type Place = { sessionId: string | null; seq: number; quote: string; title: string; owner: string; ownerId: string; agent: Agent | null }
/** `do`: what to do. `kind`: one of those that the team's standard names. `repository`: '' for the whole team. */
export type Fields = { when: string; do: string; good: string; repository: string; kind: string }
/** `on`: agents find it. `no`: taken out. `rev`: which writing of it this is; whoever changes it says which they had before them. `by`, `at`: who published it as it is now. `rank`: how often it was wanted. */
export type Entry = Fields & { id: number; rev: number; state: 'on' | 'no'; sure: 'high' | 'middle' | null; by: Person; at: number; places: Place[]; rank: number }
/** One change of an entry, as it read from then on. */
export type EntryChange = { id: number; version: number; at: number; userId: string; name: string; words: string; state: Entry['state']; when: string; do: string; good: string }
export type EntryDetail = Entry & { why: string; history: EntryChange[] }
/**
 * One difference between the knowledge as it is and as the agents would have it, who went through the sessions. `isOutdated`: somebody has changed the entry since. `entries`: those
 * that it is about; of several that become one, the first stays. `people`: in the sessions of how many it was seen. `until`: nobody has decided about it by then, and it goes.
 * `editedBy`, which administrator has put it right since. `seal`: whoever decides about it gives this back, so that what they decide about is what they have seen.
 */
export type Proposal = Partial<Fields> & {
  id: number; at: number; until: number; isOutdated: boolean; runId: number; what: 'new' | 'change' | 'merge' | 'out'; entries: number[]; sure: 'high' | 'middle' | null; why: string; places: Place[]; people: number
  editedBy: string | null; seal: string
}
export type Version = { id: number; at: number; userId: string; name: string; words: string }
/** How the team's standard should read. Of the agents, a line under a heading; of a member (`by`), all of it, `before` and `after`. */
export type Idea = { id: number; at: number; by: Person | null; under: Heading | null; add: string; takeOut: string; before: string; after: string; isOutdated: boolean; why: string }
/** What came of one version of the skill 团队知识. */
export type SkillFigures = { version: number; at: number; note: string; looked: number; found: number }
/** A line of the skill that is new, or gone. */
export type SkillLine = { how: 'in' | 'out'; line: string }
/** `version`: 0 while there is none. `draft`: for administrators, the seal of how an agent would have it from now on, which is published with what was found; '' where nothing of the kind waits. */
export type SkillShown = { version: number; now: SkillFigures | null; before: SkillFigures | null; draft: string }
/**
 * What comes of publishing just these, `ids`: which version of the skill, null where that stays as it is, and what is different in it. `hasWords`: also by what
 * an agent has written, and `why`. `seal`: given back with the press.
 */
export type Coming = { ids: number[]; version: number | null; lines: SkillLine[]; hasWords: boolean; why: string; seal: string }

export type Spent = { input: number; output: number; cached: number; dollars: number }
export type Dropped = { words: string; why: string }
/**
 * One time that agents went through the sessions. `partly`: of how many only the beginning was read, as they are long; the rest is read the next time. `left`: how many they did not get to; `unread`: those among them that they were given and did not read, and why.
 * `notOpen`: why nothing of what they wrote is to be seen any more. `dropped`: what they
 * brought that was not in order. `written`: of one that did not come to its end, how much they had written by then. `spent` grows while it goes on.
 */
export type Run = {
  id: number; state: 'waiting' | 'running' | 'done' | 'failed' | 'halted'; askedAt: number; beganAt: number | null; endedAt: number | null; agent: Agent; model: string
  read: number; partly: number; left: number; notOpen: string; unread: { title: string; why: string }[]; note: string; why: string; count: number; dropped: Dropped[]; written: number; spent: Spent | null; step: string; progress: { read: number; unread: number; all: number } | null
}
/** The agent that is connected to the team server. `unit`: in what it says what it uses. `isPlan`: with an account that is paid by the month. `by`, `at`: who connected it, and when it was tried last. */
export type ServerAgent = { kind: string; name: string; state: 'untried' | 'ok' | 'failed'; unit: 'dollars' | 'tokens'; isPlan: boolean; by: Person; at: number | null }
export type Night = {
  isOn: boolean; at: string; times: string[]; sessions: number; monthly: { dollars: number; tokens: number }; model: string; agent: ServerAgent | null; now: Run | null; last: Run | null
  /** None has come to its end yet: the first one only reads a few sessions, however many are set. */
  isFirst: boolean
  /** In dollars, or millions of tokens: as the agent tells it. */
  month: { spent: number; isOver: boolean }
  admins: string[]
}
export type KnowledgePage = { entries: Entry[]; proposals: Proposal[]; version: Version | null; ideas: Idea[]; kinds: string[]; repositories: string[]; skill: SkillShown | null; night: Night }

/** What administrators see of the agent on the server. Nothing in it tells what it signs in with. `busy.link`, `code`: to be opened and agreed to. */
export type AgentSetup = {
  hasRoom: boolean; failed: string
  busy: { what: 'installing' | 'signing' | 'trying'; kind: string; link?: string; code?: string; until?: number } | null
  now: { way: string; why: string; version: string; triedAt: number | null } | null
  kinds: {
    kind: string; name: string; isAdvised: boolean; about: string; installs: string; models: { id: string; name: string }[]; isLooking: boolean
    program: { version: string; isOurs: boolean; isEnough: boolean } | null; ways: { id: string; name: string; about: string; hint: string; isLink: boolean }[]
  }[]
}

export type Addition = { repository: string; text: string }
export type StandardChange = { id: number; repository: string; at: number; userId: string; name: string; words: string; before: string; after: string }
/** `id`: of the last change, for whoever writes to say what they had before them. */
export type StandardPage = {
  standard: Standard; additions: Addition[]; id: number; headings: { id: Heading; name: string; about: string }[]; fixed: string[]; history: StandardChange[]; ideas: Idea[]
}

export type ReadSession = { id: string; title: string; agent: Agent; isRead: boolean }
/** An entry that a session has asked for. */
export type UsedEntry = { id: number; when: string; do: string }

/** What somebody presses. `rev`: the entry as they had it before them; when somebody else has changed it since, it is not done. Administrators decide all of it; of anybody else, `saveStandard` is a proposal. */
export type Deed =
  | { do: 'edit'; id: number; fields: Fields; rev: number }
  | { do: 'withdraw'; id: number }
  /** What was found at night, as far as it is ticked: `seen`, the seal of each; `skill`, that of what comes of it. */
  | { do: 'publish'; seen: Record<number, string>; skill: string }
  /** Other words on something found, which are published with it. */
  | { do: 'putRight'; id: number; fields: Fields; seal: string }
  | { do: 'leave'; id: number; why: string }
  | { do: 'leaveAll'; seen: Record<number, string>; draft: string; why: string }
  | { do: 'undo'; undo: string }
  /** 0: to before there was any. */
  | { do: 'goBack'; version: number }
  | { do: 'saveStandard'; standard: Standard; additions: Addition[]; basedOn: number; why: string }
  | { do: 'standardBack'; id: number }
  | { do: 'settleIdea'; id: number; isTaken: boolean; why: string }
  | { do: 'night'; change: Partial<{ isOn: boolean; at: string; sessions: number; monthlyDollars: number; monthlyTokens: number; model: string }> }
  | { do: 'start' | 'halt' }
  | { do: 'takeWritten'; run: number }
  | { do: 'read'; sessionId: string; isRead: boolean }
/** `undo`: by this it is taken back; null where there is nothing to take back. `isProposed`: it waits for an administrator. `version`: of the skill, where a new one came of it. */
export type Done = { undo?: string | null; isProposed?: boolean; count?: number; version?: number; id?: number | string }

/** What an administrator does about the agent on the server. `secret` goes to the server and nowhere else, and is never given back. */
export type AgentDeed = { do: 'install'; kind: string } | { do: 'connect'; kind: string; way: string; secret?: string } | { do: 'try' | 'cancel' | 'disconnect' }

/** An entry as an agent gets it. `note`: what to look out for. */
export type FoundEntry = Pick<Entry, 'id' | 'kind' | 'when' | 'do' | 'good' | 'repository'> & { note: string }
/** `session`: which one asks, by the name that it has on the server, as far as anybody knows. */
type Asking = { session: string | null }

declare module 'orca' {
  interface PluginRequests {
    'knowledge.page': { output: Answer<KnowledgePage> }
    'knowledge.entry': { input: { id: number }; output: Answer<EntryDetail> }
    /** For administrators, before they publish. */
    'knowledge.coming': { input: { ids: number[] }; output: Answer<Coming> }
    /** The newest first, so many at a time. `before`: only those that are older than this one; 0 for the newest. */
    'knowledge.versions': { input: { before: number }; output: Answer<Version[]> }
    'knowledge.standard': { output: Answer<StandardPage> }
    'knowledge.reading': { output: Answer<ReadSession[]> }
    /** Whether one of this person's own sessions may be read at night, shared with whom ever it is. */
    'knowledge.isRead': { input: { sessionId: string }; output: Answer<boolean> }
    'knowledge.usedIn': { input: { sessionId: string }; output: Answer<UsedEntry[]> }
    'knowledge.agent': { output: Answer<AgentSetup> }
    /** By a press on the panel alone. */
    'knowledge.do': { input: Deed; output: Answer<Done> }
    'knowledge.connect': { input: AgentDeed; output: Answer<null> }

    /** Has the copy put onto the computer of this Orca, in which an agent there looks something up. */
    'knowledge.takeCopy': { output: Answer<null> }
    /** Those that were found in the copy on a computer, as they are now. */
    'knowledge.fetch': { input: Asking & { ids: number[] }; output: Answer<{ found: FoundEntry[] }> }
    'knowledge.show': { input: Asking & { id: number }; output: Answer<{ found: FoundEntry[] }> }
  }
}
