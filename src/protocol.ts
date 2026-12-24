/** The contract between the panel and its worker, declared once for both. */

export type Role = 'view' | 'edit'
export type Visibility = 'private' | 'people' | 'team'
export type SessionState = 'starting' | 'working' | 'idle' | 'waiting' | 'closed'

/**
 * Why a request did not work out, as far as the panel does something else about it. `unreachable`: the server never heard
 * of it. `unsure`: it may have been done all the same. `refused`: the server or a computer said no, and why.
 */
export type Trouble = 'not_joined' | 'signed_out' | 'unreachable' | 'unsure' | 'old_server' | 'offline' | 'refused' | 'failed'
export type Failure = { ok: false; kind: Trouble; text: string }
/** What the worker answers. It does not throw: Orca passes on what was thrown without the kind of trouble it was. */
export type Answer<T> = { ok: true; value: T } | Failure
/** What an answer holds when all went well. */
export type ValueOf<A> = A extends { ok: true; value: infer V } ? V : never

export type Person = { id: string; name: string }
/** Which agent a session is of: the kind as Orca calls it, and the name people know it by. */
export type Agent = { kind: string; name: string }
/** One that Orca can start in a workspace. `isDefault`: the one this person chose in Orca for new sessions. */
export type InstalledAgent = Agent & { isDefault: boolean }
/**
 * What an agent gets of a conversation that it goes on with. `exact`: all of it, as a session of its own; that is only for
 * Claude with a session of Claude's. For any agent, which begins anew: `latest`, where it stopped and where the rest is to
 * be read; `full`, the whole of it to read first.
 */
export type Gets = 'exact' | 'latest' | 'full'
/**
 * `problem`: why the login is gone or, while there is one, why the sessions on this computer cannot be kept up to date.
 * `connects`: false for someone who joined without connecting this computer, until they connect it.
 */
export type Status = { me: (Person & { isAdmin: boolean }) | null; server: string; online: boolean; problem: string; connects: boolean }
/**
 * Someone in the team as every member sees them. `sessions`, `running` and `waiting` count what the one who asks may open,
 * nothing else. Only newer servers say `isAdmin` and `online`: whether one of their computers is connected.
 */
export type Colleague = Person & { isAdmin?: boolean; online?: boolean; sessions: number; running: number; waiting: number }
export type Rules = { repositories: string[]; visibility: 'private' | 'team'; keepDays: number }
/**
 * `connected`: how many of their computers are connected now. `kept`: how many sessions of people who left are in their
 * care, besides their own. `keeper`: who has the sessions of someone who left; null if nobody in the team does. Older
 * servers leave out the last two, and cannot do anything about someone who left. `unshared`, `keptUnshared`: how many of
 * `sessions` and of `kept` are not shared, so that whoever takes over cannot open them. A server that leaves these out
 * lets them open all.
 */
export type Member = Person & {
  isAdmin: boolean; leftAt: number | null; sessions: number; working: number; lastActive: number | null; connected: number; kept?: number; keeper?: string | null
  unshared?: number; keptUnshared?: number
}
export type LogEntry = { at: number; name: string; text: string }

/** What was said last. */
export type Preview = { from: 'person' | 'agent'; text: string }
/** The step an agent is at, or wants its owner to allow: a tool and what it is used on. */
export type Doing = { name: string; about: string }
/** What a list shows about a session besides its title; older servers and computers leave it out. */
export type Gist = { preview?: Preview | null; model?: string; messages?: number; doing?: Doing | null }
/**
 * What this person may write into a session. `own`: it is theirs. `ask`: each message needs its owner's consent first.
 * `direct`: it goes straight in. `none`: nothing, and why. The worker says it of every session it lists; no server does.
 */
export type Composer = { kind: 'own' | 'ask' | 'direct' } | { kind: 'none'; why: NoBox }
/**
 * `view`: its owner lets them read only. `waiting`: its agent waits for its owner to allow a step. `left`: its owner
 * has left the team. `disconnected`: its owner disconnected the computer it is on.
 */
export type NoBox = 'view' | 'waiting' | 'left' | 'disconnected'

/**
 * Orca cannot open a session in anything that takes a message. `folder`: it could, once this folder, which the session is
 * about, is one of its workspaces; without it, that is not what is missing.
 */
export type NoWayIn = { folder?: string }

export type Session = Gist & {
  id: string
  title: string
  owner: string
  ownerId: string
  /** Older servers leave it out. */
  ownerLeft?: boolean
  project: string
  remote: string
  branch: string
  state: SessionState
  /** What it was at when its computer was last heard of. That is not connected now, so `state` says `closed`, though nobody knows. */
  lastState?: SessionState
  /** Only with `lastState`: when the server found that computer gone, or that it was not back when the server itself had started. Older servers do not say. */
  lostAt?: number
  /** Its computer was disconnected, or its owner has left: no message reaches it before it is connected again. Older servers do not say. */
  disconnected?: boolean
  updatedAt: number
  visibility: Visibility
  role: Role
  mine: boolean
  canOpen: boolean
  canEdit: boolean
  /** Only for its owner: a project's `.env` was gone when it was uploaded, so passwords from there may be left in it. */
  envMissing?: boolean
  /** Only for its owner: what the session is called on the computer that the server goes by, and that computer. */
  sourceId?: string
  hostId?: string
  /** Only for its owner, and only from a worker: it is on a computer that their Orca reaches, where Orca can open it. */
  here?: boolean
  /** Only of one's own that is closed on this computer, and only from `session.get`: why no message can get into it; null when there is a way. */
  noWayIn?: NoWayIn | null
  /** the passage that matched a search */
  excerpt?: string
  composer?: Composer
}
export type Grant = { userId: string; role: Role }
export type Visit = { name: string; kind: 'view' | 'message' | 'takeover'; at: number }
/** All three are only for its owner. `collected`: the team stores it by itself, so it stays on the server when it stops being shared. */
export type SessionDetails = Session & { grants?: Grant[]; visits?: Visit[]; collected?: boolean }
/** `unsure`: it may be in the session. `repeated`: it was there already, and was not typed again. `why` is for the first two. */
export type Delivery = { outcome: 'not_sent' | 'unsure' | 'sent' | 'repeated'; why: string }
export type Access = { visibility: Visibility; role: Role; grants: Grant[] }
export type Filter = { search?: string; ownerId?: string; project?: string; running?: boolean; everyones?: boolean; limit?: number }

/** A session in this person's own files. It says `lastState` and `disconnected` only where the server, not a computer, was asked what it is at. */
export type OwnSession = Gist & Pick<Session, 'lastState' | 'disconnected'> & {
  id: string
  title: string
  state: SessionState
  updatedAt: number
  project?: string
  /** set once it is on the team server */
  sharedId: string | null
  visibility: Visibility
  role?: Role
  envMissing?: boolean
  /** Only for one that is on the server: the team stores it by itself, so it stays there when it stops being shared. */
  collected?: boolean
  composer?: Composer
}
/**
 * A row of “我的”, of whichever agent. `hostId`: the computer whose program reads its conversation, so that it can be
 * shared and opened. null: only Orca told of it, and there is nothing of it but what stands here. `here`: as of a `Session`.
 * `byBot`: one of Orca's bots ran it by itself, see `isBotRun`.
 */
export type ListedSession = OwnSession & { agent: Agent; branch?: string; hostId: string | null; workspaceId?: string | null; here?: boolean; byBot?: true }
/** A session as Orca knows it, to open it there: the workspace that its folder is in, if any, its agent's kind, and its name in that agent's files. */
export type InOrca = { workspaceId: string | null; agent: string; sessionId: string }
/** In what a session is opened that is closed: in a chat of Orca's, where Orca has one for it, or in a terminal. */
export type Way = 'chat' | 'terminal'
/**
 * What there is to know of a session once it was opened, besides that it is in front. `said`: where it went on, if that is
 * not what was asked for, and what this person can do; empty when there is nothing to say. `copy`: it is in a chat, and
 * this is what to ask for to go on with a copy of it in a terminal, as Orca's own history offers it; null where it is not,
 * or where Orca does not do that with its agent. `folder`: Orca has a chat for it once this folder is one of its workspaces.
 */
export type InChat = { said: string; copy: InOrca | null; folder?: string }
/**
 * How it went to have the sessions of every agent listed by Orca, which knows those on the computer it runs on.
 * `more`: there may be older ones, which it does not give. `reading`: it is not done yet, and is told of when it is.
 * `elsewhere`: they are on another computer, of which it tells nothing. `old`, `not_allowed`, `failed`: why there are none.
 */
export type OrcaList = { kind: 'listed'; more: boolean } | { kind: 'reading' | 'elsewhere' | 'old' | 'not_allowed' } | { kind: 'failed'; why: string }
/** Newest first. `read`: how many of them the program on that computer listed: Claude's alone, and only so many of the newest. */
export type OwnList = { sessions: ListedSession[]; read: number; orca: OrcaList }
/**
 * `hostId`: only set for one that was connected once. `usedBy`: a colleague who has the same system account there now.
 * `outdated`: its program is not the one that the team server hands out now, so connecting it again brings that one.
 */
export type Computer = { place: string; hostId: string | null; name: string; online: boolean; usedBy?: string | null; outdated?: boolean }
/** `outdated`: see `Computer`. */
export type WorkspaceChoice = { id: string; name: string; project: string; branch: string; computer: string; ready: boolean; outdated?: true }

/** Stands in what a person said, on a line of its own, where a picture was: pictures are not uploaded. */
export const PICTURE = '［图片］'

/** Stands in the place of what a step gave, where it gave nothing. */
export const NO_OUTPUT = '（没有输出）'

/** What is missing at the end of a text on a page: so many characters. */
export type Cut = { left: number }
/** `cut`: only of a text that a page has no more than the beginning of. `text` ends with a note about it then. */
export type Shortened = { text: string; cut?: Cut }

/** `command`: what it ran, all of it and nothing else; null when that is too long for a page. A step that ran none does not say it. */
export type Call = { name: string; about: string; input: string; output: string; failed: boolean; command?: string | null; outputCut?: Cut }
export type Step = { kind: 'text' } & Shortened | { kind: 'calls'; calls: Call[] }
/**
 * What someone said and what the agent did about it; `earlier` is the end of a turn that began on an older page. `by`:
 * who wrote it into the session through the team; `text` is their words then, without their name in front. What has
 * none, the session's owner typed there.
 */
export type Turn = { id: string; from: 'person' | 'program' | 'summary' | 'earlier'; at: number; steps: Step[]; by?: Person } & Shortened
/** `turns` are newest first; `before` leads to the older ones. */
export type Page = { turns: Turn[]; before: number | null }

/**
 * `mine`: one of this person's own sessions is among those that changed. `jobs`: something that takes long began, ended or
 * was read. `agents`: Orca has something new to list of the sessions on this computer.
 */
export type Change = { what: 'status' | 'computers' | 'jobs' | 'agents' } | { what: 'sessions'; mine: boolean } | { what: 'items'; sessionId: string }

/**
 * What a computer counted in the folder of a session, see `host/code.mjs`: files that are not committed, commits that
 * no remote has, and whether the branch was pushed. null: it could not count that, which is not none. A program from
 * before commits were counted says nothing of them.
 */
export type Counted = { changed: number | null; unpushed?: number | null; pushed?: 'before' | 'never' | 'nowhere' | 'outside' | null }
/**
 * No id: nothing is shared yet, and its owner has to say that they want it all the same. A project's `.env` is gone; or,
 * with `oldProgram`, the program on that computer is from before it looked for that, and nobody knows whether it is.
 * `removed`: how many passwords and the like the computer left out; null when its answer was lost, which is not none.
 */
export type Shared = { id: string | null; removed: number | null; oldProgram?: true } & Counted
/** `handedOff`: only where an agent began anew with it; of an exact copy, which Orca opened, there is nothing more to say. */
export type TakenOver = { warnings: string[]; handedOff?: HandedOff }
/**
 * `began`: `yes`, Orca saw the agent work; `unsure`, its terminal is open and nobody saw it begin, so it may not have got
 * its prompt; `ended`, it is gone again, and its terminal shows why; `no`, Orca did not start it. `prompt`: for whoever
 * has to give it to the agent themselves, so not after a `yes`.
 */
export type HandedOff = { agent: Agent; began: 'yes' | 'unsure' | 'ended' | 'no'; prompt?: string }

/**
 * What takes long, and what is asked for: sharing a session, continuing one in a workspace, connecting a computer, and
 * writing into a session. `title` names the session or the computer for whoever reads later what became of it. A message
 * without `messageId` gets the one of the last message to that session that did not surely arrive, if the words are the same.
 * A session is gone on with by Claude in an exact copy where nothing else is asked for, as the panel of before does not.
 */
export type Work =
  | { kind: 'share'; title: string; hostId: string; sessionId: string; access: Access; confirmed?: boolean }
  | { kind: 'takeOver'; title: string; id: string; workspaceId: string; agent?: Agent; gets?: Gets }
  | { kind: 'connect'; title: string; place: string }
  | { kind: 'say'; title: string; id: string; text: string; messageId?: string }
export type WorkResult = { share: Shared; takeOver: TakenOver; connect: null; say: Delivery }
/**
 * One thing the worker is doing or has done, kept until the panel says that this person has read what became of it: the
 * panel may be closed meanwhile. `about`: what it is done to; the same is not done to the same thing twice at once.
 * A failure of the kind `unsure`: nobody knows whether it was done. `read`: this person has read what became of it, and
 * the worker keeps it all the same: a message that did not surely arrive, whose words get the same id when sent again.
 */
export type Job = {
  id: string
  about: string
  work: Work
  startedAt: number
  state: 'running' | 'done' | 'failed'
  endedAt?: number
  result?: WorkResult[Work['kind']]
  failure?: Failure
  read?: boolean
}

/** What the team's list is made of. `active`: every session that is open somewhere, however long ago it was used. */
export type TeamView = { people: Colleague[]; projects: string[]; sessions: Session[]; active: Session[] }
/** All that the panel shows first. `team`: null for someone who has not joined; a failure when the server could not be asked. */
export type Opening = { status: Status; jobs: Job[]; team: Answer<TeamView> | null }

declare module 'orca' {
  interface PluginRequests {
    /** One answer for all the panel shows first, and again whenever the team's list is read anew. */
    'panel.open': { input: { filter: Filter }; output: Answer<Opening> }
    'jobs.list': { output: Answer<Job[]> }
    /** Answers at once, with the job that goes on from now; with the one that runs already, when the same is being done. */
    'jobs.start': { input: Work; output: Answer<Job> }
    /** This person has read what became of it. `forget`: of a message that did not arrive, that nothing is to be known any more. */
    'jobs.dismiss': { input: { id: string; forget?: boolean }; output: Answer<null> }

    'team.status': { output: Answer<Status> }
    /** `connect`: false to join without connecting this computer; `computers.connect` with the place `local` does that later. */
    'team.join': { input: { server: string; name: string; code: string; connect?: boolean }; output: Answer<Status> }
    'team.leave': { output: Answer<Status> }
    'team.people': { output: Answer<Person[]> }
    'team.rules': { output: Answer<Rules> }
    'team.setRules': { input: Rules; output: Answer<Rules> }
    'team.members': { output: Answer<Member[]> }
    'team.log': { output: Answer<LogEntry[]> }
    'team.removeMember': { input: { userId: string; successorId: string }; output: Answer<null> }
    /** The sessions of someone who has left already go to somebody else. */
    'team.handOver': { input: { userId: string; successorId: string }; output: Answer<null> }
    'team.promote': { input: { userId: string }; output: Answer<null> }
    /** A code for a member whose login is lost, or for someone who left to come back with. */
    'team.relogin': { input: { userId: string }; output: Answer<{ server: string; code: string }> }
    /** With `self`, a code for signing in on another computer of one's own. */
    'team.invite': { input: { self: boolean }; output: Answer<{ server: string; code: string }> }

    'computers.list': { output: Answer<Computer[]> }
    'computers.connect': { input: { place: string }; output: Answer<null> }
    'computers.disconnect': { input: { hostId: string }; output: Answer<null> }
    /** Claude's alone, for the panel of before, which would offer to share any other as well. */
    'computers.sessions': { input: { hostId: string }; output: Answer<OwnSession[]> }
    /** Those of every agent, as far as Orca lists them. */
    'computers.allSessions': { input: { hostId: string }; output: Answer<OwnList> }
    /** Goes to where it runs; one that is closed is opened, in a chat if nothing else is asked for. A failure says why not, and what can be done. */
    'session.openInOrca': { input: InOrca & { way?: Way }; output: Answer<InChat | null> }
    /** Goes on in a terminal with a copy of one that is in a chat, which stays as it is. Asked for again, it goes to that terminal as long as that is there. */
    'session.copyInTerminal': { input: InOrca; output: Answer<null> }
    /** Adds the folder that a session is about to Orca, where it is a project with one workspace from then on. Answers with the folder. */
    'session.addFolder': { input: Pick<InOrca, 'agent' | 'sessionId'>; output: Answer<string> }
    'workspaces.list': { input: { project: string }; output: Answer<WorkspaceChoice[]> }
    /** Those that Orca can start there. Takes a moment: Orca looks for each on that computer. */
    'workspaces.agents': { input: { workspaceId: string }; output: Answer<InstalledAgent[]> }

    'sessions.list': { input: Filter; output: Answer<Session[]> }
    'sessions.projects': { output: Answer<string[]> }
    /** null once it is no longer shared */
    'session.get': { input: { id: string }; output: Answer<SessionDetails | null> }
    'session.page': { input: { id: string; before?: number }; output: Answer<Page> }
    /** Puts one of this person's sessions on the server; says what was left out and what is not committed. `confirmed`: see `Shared`. */
    'session.share': { input: { hostId: string; sessionId: string; access: Access; confirmed?: boolean }; output: Answer<Shared> }
    'session.setAccess': { input: { id: string; access: Access }; output: Answer<null> }
    'session.remove': { input: { id: string }; output: Answer<null> }
    /** Never fails: what to do next depends on whether the message may have arrived. The same `messageId` is the same message. */
    'session.say': { input: { id: string; text: string; messageId: string }; output: Answer<Delivery> }
    'session.takeOver': { input: { id: string; workspaceId: string }; output: Answer<TakenOver> }
    /** Brings one of this person's own sessions to the front in Orca, and opens it first if it is closed. */
    'session.show': { input: { hostId: string; sessionId: string; way?: Way }; output: Answer<InChat | null> }
  }
  interface PluginPanelEvents {
    changed: Change
  }
}
