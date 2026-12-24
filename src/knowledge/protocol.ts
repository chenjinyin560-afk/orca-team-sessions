/** What the page 知识 and its worker say to each other; and what an agent of this person's asks for by `team know`. */
import type { Heading, Standard } from '../../host/knowledge/standard.mjs'
import type { Agent, Answer, Person } from '../protocol'

/** Where something was said. `sessionId`: null where this person may not go there, or not any more. */
export type Place = { sessionId: string | null; seq: number; quote: string; title: string; owner: string; ownerId: string; agent: Agent | null }
/** `do`: what to do. `kind`: one of those that the team's standard names. `repository`: '' for the whole team. */
export type Fields = { when: string; do: string; good: string; repository: string; kind: string }
/** What came of having a session do what an entry says. `do`, `good`: how it should read, by what the session found out. */
export type Trial = { state: 'going' | 'ok' | 'bad'; by: string; at: number; why: string; do: string; good: string }
/** In the last 30 days: in how many sessions an entry was looked up, and what was said of it. */
export type Counts = { looked: number; useful: number; wrong: number }
/**
 * `on`: agents find it. `weak`: an administrator has taken it out until it is looked into. `cured`: what it was about does not happen any more.
 * `rev`: which writing of it this is; whoever changes it says which they had before them. `by`, `at`: who it is from as it is now. `isCuring`: somebody is changing
 * what makes it necessary. `doubt`: somebody said that it is wrong, and no administrator has looked since.
 */
export type Entry = Fields & {
  id: number; rev: number; state: 'on' | 'weak' | 'cured' | 'no'; isCuring: boolean; sure: 'high' | 'middle' | null; origin: 'hand' | 'chat' | 'night'; by: Person; at: number; places: Place[]; rank: number; counts: Counts
  wrong: { by: Person | null; why: string; at: number } | null; cured: { at: number; by: string } | null; trial: Trial | null; doubt: (Person & { why: string; at: number }) | null
}
/** One change of an entry, as it read from then on. `black`: its words were blacked out, by whom and when; that there was a change stays. */
export type EntryChange = { id: number; version: number; at: number; userId: string; name: string; words: string; state: Entry['state']; when: string; do: string; good: string; black: { by: string; at: number } | null }
/** `seen`: the sessions in which the agent that goes through them saw it used. */
export type EntryDetail = Entry & { why: string; said: { how: 'useful' | 'wrong'; by: string; why: string; at: number }[]; history: EntryChange[]; seen: (Place & { how: 'helped' | 'wrong' })[] }
/**
 * One difference between the knowledge as it is and as somebody would have it. `runId`: the agents that went through the sessions, else `by` a member. `isOwn`: this person had it
 * written down in a chat, and nobody else sees it yet. `isOutdated`: somebody has changed the entry since. `entries`: those that it is about; of several that become one, the
 * first stays. `people`: in the sessions of how many it was seen. Of what the agents found: `doubts`, who says that it is wrong, for administrators, and one's own for whoever said it;
 * `editedBy`, which administrator has put it right since. `seal`: whoever decides about it gives this back, so that what they decide about is what they have seen.
 */
export type Proposal = Partial<Fields> & {
  id: number; isOwn: boolean; by: Person | null; at: number; isOutdated: boolean; runId: number | null; what: 'new' | 'change' | 'merge' | 'out'; entries: number[]; sure: 'high' | 'middle' | null; why: string; places: Place[]; people: number
  doubts: { by: string; isMine: boolean; why: string }[]; editedBy: string | null; seal: string
}
/**
 * What need not happen any more. `doing`: somebody is changing it, `by`. `done`: it is watched whether it comes up again.
 * `again`: how often it did after it had been changed. `about`: by this a defect is known that was made for it.
 */
export type Root = { id: number; state: 'open' | 'doing' | 'done'; entryId: number | null; about: string; name: string; how: string; by: Person | null; doneAt: number | null; again: number; places: Place[] }
export type Version = { id: number; at: number; userId: string; name: string; words: string }
/** How the team's standard should read. Of the agents, a line under a heading; of a member (`by`), all of it, `before` and `after`. */
export type Idea = { id: number; at: number; by: Person | null; under: Heading | null; add: string; takeOut: string; before: string; after: string; isOutdated: boolean; why: string }
/** What came of one version of the skill 团队知识. */
export type SkillFigures = { version: number; at: number; note: string; looked: number; found: number; useful: number; wrong: number }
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
 * brought that was not in order. `written`: of one that did not come to its end, what they had written by then. `spent` grows while it goes on.
 */
export type Run = {
  id: number; state: 'waiting' | 'running' | 'done' | 'failed' | 'halted'; askedAt: number; beganAt: number | null; endedAt: number | null; agent: Agent; model: string
  read: number; partly: number; left: number; notOpen: string; unread: { title: string; why: string }[]; note: string; why: string; count: number; dropped: Dropped[]; written: Proposal[] | null; spent: Spent | null; step: string; progress: { read: number; all: number } | null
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
export type KnowledgePage = { entries: Entry[]; proposals: Proposal[]; roots: Root[]; version: Version | null; ideas: Idea[]; kinds: string[]; repositories: string[]; skill: SkillShown | null; night: Night }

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
/** What would come of a few sessions by two texts. */
export type StandardTrial = {
  id: number; state: Run['state']; askedAt: number; endedAt: number | null; why: string; titles: string[]; spent: Spent | null; step: string
  outcomes: { name: string; changes: (Partial<Fields> & { what: Proposal['what']; why: string })[]; dropped: Dropped[] }[]
}
/** `id`: of the last change, for whoever writes to say what they had before them. */
export type StandardPage = {
  standard: Standard; additions: Addition[]; id: number; headings: { id: Heading; name: string; about: string }[]; fixed: string[]; history: StandardChange[]; ideas: Idea[]; trials: StandardTrial[]
  sessions: { id: string; title: string; owner: string; updatedAt: number; agent: Agent }[]
}

export type ReadSession = { id: string; title: string; agent: Agent; isRead: boolean }
/** An entry that a session has read. `mine`: what this person has said of it there. */
export type UsedEntry = { id: number; when: string; do: string; state: Entry['state']; mine: 'useful' | 'wrong' | null }
/** What the agents did in one run, line by line. `why`: why nobody can read it any more. */
export type RunLog = { lines: { id: number; text: string }[]; why: string }

/**
 * What somebody presses. `rev`, `seen`: the entry or entries as they had them before them; when somebody else has changed one since, it is not done.
 * Of whoever is no administrator, `write`, `edit`, `withdraw`, `take` of their own and `saveStandard` are proposals; what else decides is not theirs.
 */
export type Deed =
  | { do: 'write'; fields: Fields }
  | { do: 'edit'; id: number; fields: Fields; rev: number; why: string }
  | { do: 'wrong'; id: number; why: string; sessionId?: string }
  | { do: 'useful'; id: number; sessionId?: string }
  | { do: 'withdraw'; id: number; why: string }
  | { do: 'holds'; id: number }
  | { do: 'blackOut'; id: number; rev: number }
  | { do: 'skill'; id: number; name: string; steps: string }
  | { do: 'take'; id: number; fields?: Partial<Fields>; seen?: Record<number, number> }
  | { do: 'leave'; id: number; why: string }
  /** What was found at night, as far as it is ticked: `seen`, the seal of each; `skill`, that of what comes of it. */
  | { do: 'publish'; seen: Record<number, string>; skill: string }
  /** Other words on something found, which are published with it. */
  | { do: 'putRight'; id: number; fields: Fields; seal: string }
  /** Something found is wrong: for the administrator who publishes it. */
  | { do: 'doubt'; id: number; why: string }
  | { do: 'leaveAll'; seen: Record<number, string>; draft: string; why: string }
  | { do: 'undo'; undo: string }
  | { do: 'goBack'; version: number }
  | { do: 'rootDone' | 'rootStop'; id: number }
  /** Of an entry whose trouble is to be put an end to: `id` of what came of it is that of the root. */
  | { do: 'root'; id: number }
  | { do: 'saveStandard'; standard: Standard; additions: Addition[]; basedOn: number; why: string }
  | { do: 'standardBack'; id: number }
  | { do: 'tryStandard'; standard: Standard; additions: Addition[]; sessionIds: string[] }
  | { do: 'settleIdea'; id: number; isTaken: boolean; why: string }
  | { do: 'night'; change: Partial<{ isOn: boolean; at: string; sessions: number; monthlyDollars: number; monthlyTokens: number; model: string }> }
  | { do: 'start' | 'halt' }
  | { do: 'takeWritten'; run: number }
  | { do: 'read'; sessionId: string; isRead: boolean }
/** `undo`: by this it is taken back; null where there is nothing to take back. `isProposed`: it waits for an administrator. `version`: of the skill, where a new one came of it. */
export type Done = { undo?: string | null; isProposed?: boolean; entry?: number | null; count?: number; version?: number; id?: number | string }

/** What an administrator does about the agent on the server. `secret` goes to the server and nowhere else, and is never given back. */
export type AgentDeed = { do: 'install'; kind: string } | { do: 'connect'; kind: string; way: string; secret?: string } | { do: 'try' | 'disconnect' }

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
    'knowledge.versions': { output: Answer<Version[]> }
    'knowledge.standard': { output: Answer<StandardPage> }
    'knowledge.reading': { output: Answer<ReadSession[]> }
    /** Whether one of this person's own sessions may be read at night, shared with whom ever it is. */
    'knowledge.isRead': { input: { sessionId: string }; output: Answer<boolean> }
    /** What was written after the line `after`. */
    'knowledge.log': { input: { run: number; after: number }; output: Answer<RunLog> }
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
    'knowledge.note': { input: Asking & { when: string; do: string; good: string; repository: string }; output: Answer<{ said: string }> }
    'knowledge.used': { input: Asking & { id: number; isUseful: boolean }; output: Answer<null> }
    'knowledge.checked': { input: Asking & { id: number; holds: boolean }; output: Answer<{ said: string }> }
    /** Once this person has pressed, as everybody reads it. */
    'knowledge.sayWrong': { input: Asking & { id: number; why: string }; output: Answer<null> }
    'knowledge.sayBetter': { input: Asking & { id: number; why: string; act: string; good: string }; output: Answer<{ said: string }> }
  }
}
