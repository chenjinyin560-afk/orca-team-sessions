/** The contract between the panel and its worker, declared once for both. */
import type { ConnectStep } from './own-computers/protocol'

export type Role = 'view' | 'edit'
export type Visibility = 'private' | 'people' | 'team'
/** `unknown`: nobody can tell. Only Claude Code notes which sessions it has open; of any other agent, Orca knows those that run in it. */
export type SessionState = 'starting' | 'working' | 'idle' | 'waiting' | 'closed' | 'unknown'

/**
 * Why a request did not work out, as far as the panel does something else about it. `unreachable`: the server never heard
 * of it. `unsure`: it may have been done all the same. `refused`: the server or a computer said no, and why.
 */
export type Trouble = 'not_joined' | 'signed_out' | 'unreachable' | 'unsure' | 'old_server' | 'offline' | 'refused' | 'failed'
  // What the official tool of Feishu Project says, see src/feishu/project/tool.ts.
  | 'no_tool' | 'tool_signed_out' | 'no_feishu' | 'no_defect' | 'odd_answer' | 'not_open' | 'password'
/** What more is known of a failure, for whoever has to find out why it was: one line under the other, each with its name. Nothing in it is what somebody wrote. `at`: when it was. */
export type Detail = { at: number; lines: [name: string, value: string][] }
export type Failure = { ok: false; kind: Trouble; text: string; detail?: Detail }
/** What the worker answers. It does not throw: Orca passes on what was thrown without the kind of trouble it was. */
export type Answer<T> = { ok: true; value: T } | Failure
/** What an answer holds when all went well. */
export type ValueOf<A> = A extends { ok: true; value: infer V } ? V : never

export type Person = { id: string; name: string }
/** Which agent a session is of: the kind as Orca calls it, and the name people know it by. */
export type Agent = { kind: string; name: string }
/**
 * One that Orca can start in a workspace. `isDefault`: the one this person chose in Orca for new sessions. `noChat`: Orca
 * opens it in a terminal alone: for want of a chat of this agent, or as there are none in this place.
 */
export type InstalledAgent = Agent & { isDefault: boolean; noChat?: 'agent' | 'place' }
/** `id`: what Orca calls it; `name`: what people read. */
export type Named = { id: string; name: string }
/** One that Orca can start an agent with. `efforts`: how hard it can be told to think, as Orca lists them; none where it cannot be told. `isDefault`: the agent takes it by itself. */
export type Model = Named & { efforts: Named[]; isDefault: boolean }
/** With what an agent is started; what is left out is as the agent has it by itself. An effort is one of the model's, so there is none without a model. */
export type Setup = { model?: Named; effort?: Named }
/**
 * `problem`: why the login is gone or, while there is one, why the sessions on this computer cannot be kept up to date.
 * `connects`: false for someone who joined without connecting this computer, until they connect it.
 * `blocks`: what this server can do beyond the first one that was released, by the names in its `features.mjs`, as far as it is turned on there: not there until
 * it was asked, and none of the first ones that were released. `off`: those that whoever runs it has turned off; one that is in neither came after that server.
 */
export type Status = { me: (Person & { isAdmin: boolean }) | null; server: string; online: boolean; problem: string; connects: boolean; blocks?: string[]; off?: string[]; before?: LastTeam; unsure?: UnsureLogin }
/**
 * Whose login it is that the code gives with which somebody wants to join, when they have not said that it is theirs: it can
 * be a colleague's code that was pasted here. Nothing is done with it before they have. `connect`: whether this computer
 * will be connected then.
 */
export type UnsureLogin = { name: string; server: string; connect: boolean }
/**
 * The team that this person was in last on this computer, for whoever is in none now. `name`: '' where that is not known.
 * `admins`: its administrators besides them; null where that is not known. `others`: their other computers with an Orca of their own.
 */
export type LastTeam = { server: string; name: string; isAdmin: boolean; admins: string[] | null; others: string[] }
/** Someone in the team as every member sees them. Only newer servers say `isAdmin` and `online`: whether their Orca is open, or one of their computers is connected. */
export type Colleague = Person & { isAdmin?: boolean; online?: boolean }
/**
 * `online`: whether their Orca is open now, which older servers do not say. `connected`: how many of their computers are
 * connected now. `sessions`, `working`, `lastActive`: what servers until 0.2.0-beta.4 said of these; nothing here shows them, and newer ones say 0 and null.
 */
export type Member = Person & { isAdmin: boolean; leftAt: number | null; sessions: number; working: number; lastActive: number | null; online?: boolean; connected: number }
/** How much is deleted with somebody who is removed: the sessions that they share, their bots, and whether they have subscribed to anything. A server from before deletes nothing, and says none of it. `stillActs`: what does not go: in a group in Feishu they could have a colleague's agent do something also after that, until they are taken out of it. */
export type GoesWith = { sessions?: number; bots?: number; hasSubs?: boolean; stillActs?: boolean }
/** What lets new colleagues in, as administrators see it: whoever has it comes in by it until then, or until it is called off. `joined`: who did. Whatever stands in it, nobody can read here any more. */
export type Invitation = { id: string; by: Person; at: number; until: number; joined: Person[] }
/** Where a colleague gets the plugin. `isLink`: by opening that; else it is an address to be put into Orca. */
export type InstallFrom = { at: string; isLink: boolean }
/** A page that administrators can turn off for everybody. `name`: its block. `label`: as its tab says. */
export type TeamPage = { name: string; label: string; isOn: boolean }
export type LogEntry = { at: number; name: string; text: string }

/** What was said last. `failed`: that is why the agent gave no answer, in the words of its program, and nothing has come since. Older servers and computers do not say it. The conversation itself does not have it where only Orca said so; `resetsAt` is as in `NoAnswer`.
 * `retry`: it goes on by itself, and this is what was in the way until now; see `retryIn` in retrying.mjs. */
export type Preview = { from: 'person' | 'agent'; text: string; failed?: true; resetsAt?: number; retry?: { nth: number; most: number; until: number } }
/** What an agent asks its owner, and the answers to choose from; both may be cut short. */
export type Question = { text: string; options: string[] }
/**
 * The step an agent is at, or wants its owner to allow: a tool and what it is used on. Older servers leave out the rest.
 * `at`: when its turn came, by the clock of the server, unless a program from before did not say what its own is at. `asks`: only where that step is to ask its owner something.
 */
export type Doing = { name: string; about: string; at?: number; asks?: Question[] }
/** What a list shows about a session besides its title; older servers and computers leave it out. */
export type Gist = { preview?: Preview | null; model?: string; messages?: number; doing?: Doing | null }
/**
 * What this person may write into a session. `own`: it is theirs. `ask`: each message needs its owner's consent first.
 * `direct`: it goes straight in. `none`: nothing, and why. The worker says it of every session it lists; no server does.
 * `waits`: its agent waits for its owner to decide something, and what is written waits until they have: what they write themselves in Orca's
 * own chat, what a colleague writes on the team server.
 */
export type Composer = { kind: 'own' | 'direct'; waits?: true } | { kind: 'none'; why: NoBox }
/**
 * `terminal`: it is of another agent than Claude, and runs in a terminal, where no words get into such a one. `far`: Orca has nothing
 * but terminals on the computer that it is on. `view`: its owner lets them read only. `waiting`: its agent waits for its owner to allow a step, and nothing is taken there
 * meanwhile: from nobody else, nor in a terminal. `disconnected`: its
 * owner disconnected the computer it is on. `program`: nobody but a program had it. `old`, `changed`: see `noKey` of `Session`. The others are `Unreachable`.
 */
export type NoBox = 'terminal' | 'far' | 'program' | 'view' | 'waiting' | 'disconnected' | 'old' | 'changed' | Unreachable
/**
 * Of a session that is open on this computer, while words get into it only through Orca. `outside`: Orca does not have it.
 * `several`: Orca has it in more than one place. Only one's own sessions are known to be that.
 */
export type Unreachable = 'outside' | 'several'

export type Session = Gist & {
  id: string
  /** Stays the same when its owner stops sharing it and shares it anew, which gives it another `id`. Older servers do not say it. */
  thread?: string
  /** Older servers do not say it, and have Claude's alone: then the worker does. */
  agent: Agent
  title: string
  owner: string
  ownerId: string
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
  /** A colleague's, whose agent waits for them: what is written into it now, the server keeps until they have decided. Older servers do not, and then nothing can be written meanwhile. */
  keepsWords?: true
  /** It is open in one of Orca's chats. A computer with an older program says that only of other agents than Claude, or not at all. */
  inChat?: boolean
  /** Only where words cannot be typed for it, and only for whoever may write there: its Claude is too `old` for that, or its owner has `changed` what the keys do that it takes. See host/send-key.mjs. */
  noKey?: 'old' | 'changed'
  updatedAt: number
  visibility: Visibility
  role: Role
  mine: boolean
  canOpen: boolean
  canEdit: boolean
  /** Only for whoever may write into it, while it is open, and only where its computer says so: see `Asking`. */
  mode?: string
  /** `coming`: its computer still brings what was said before, the newest first; `full`: there was no more room for that. Not there once all of it is. */
  earlier?: 'coming' | 'full'
  /** Only for its owner, of a session that is for chosen people: who they are, and what each may do. Older servers say it only of a session that is asked for by itself. */
  grants?: Grant[]
  /** Only for its owner: what the session is called on the computer that the server goes by, and that computer. */
  sourceId?: string
  hostId?: string
  /** Only for its owner, and only from a worker: it is on a computer that their Orca reaches, where Orca can open it. */
  here?: boolean
  /** Only for its owner, and only from a worker: what to ask for it by once it is not on the server any more, see `unshared.ts`. */
  ownId?: string
  /** Only of one's own that is closed on this computer, and only from `session.get`: its folder is gone and no chat has it, so that a message gets into it only once they have opened it themselves. */
  needsPlace?: boolean
  /** the passage that matched a search */
  excerpt?: string
  /** What whoever asks calls it themselves, of which nobody else is told, and in which of the team's groups it is. Older servers do not know either. */
  note?: string
  shelf?: string
  composer?: Composer
}
/** `name`: only as a server tells of it. */
export type Grant = { userId: string; role: Role; name?: string }
/** All are only for its owner, as the `grants` that come with them. `decision`: which of their decisions about who may see it these are; an older server does not say. */
export type SessionDetails = Session & { decision?: number }
/**
 * `unsure`: it may be in the session. `repeated`: it was there already, and was not typed again. `queued`: it waits there, among
 * those that `session.queue` tells of. `taken_back`: somebody deleted it before it was there. `why` is for the first two,
 * for one that waits though its author wanted it to go in at once, and for one that is there as one message with what the session's owner was typing. `told`: what else came of it, for its author to know.
 * `isTakenOut`: it had arrived where it waits, and somebody took it out there: sent once more, it is another message.
 * `isAway`: it was not sent as the session's computer was not connected: once that is, it can go, and nothing sends it by itself.
 * `isLost`: it was typed there, and did not get into the session: see `LOST` in host/not-delivered.mjs. Sent once more it keeps its name, by which it is looked for first.
 */
export type Delivery = { outcome: 'not_sent' | 'unsure' | 'sent' | 'repeated' | 'queued' | 'taken_back'; why: string; told?: string; isTakenOut?: true; isAway?: true; isLost?: true }
/** What can be done with a message that waits; which of these this person may, the server says for each. */
export type QueueAct = 'now' | 'move' | 'edit' | 'delete'
/**
 * A message that waits to get into a session. `place`: `queue`, in the queue of Orca's chat; `way`, it is just being
 * brought there; `opening`, the owner's Orca is opening the session for it; `in`, nobody can take it back any more; `stopped`, its owner stopped
 * the agent, and it waits until they have it go on. `by`: null
 * where no person wrote it, and `from` says what did. `text`: null where its words are not told, as nobody could take the passwords out.
 */
export type QueueEntry = {
  id: string
  /** Only of one's own: what the panel that it was sent from calls it, see `messageId`. */
  sentAs?: string
  /** Another one as soon as it says something else: whoever has it go now, means what stood there. A server from before says none. */
  version?: string
  place: 'queue' | 'way' | 'opening' | 'in' | 'stopped'
  by: Person | null
  from?: 'agent' | 'automation'
  text: string | null
  at: number | null
  may: QueueAct[]
  /** It does not go by itself: it came back from the session, or could not be sent. */
  stuck?: 'returned' | 'failed'
  /** Orca's own name for why it came back. A server or an Orca's plugin from before says none. */
  whyStuck?: string
  /** A password was taken out of `text`: changed from here, the message would lose it. */
  cleaned?: boolean
  /** Somebody had it go before others: `now`, as soon as the agent takes anything; `front`, to a place further ahead. */
  passed?: { by: string; how: 'now' | 'front' }
  /** Somebody else changes it right now; until then it does not go. */
  editedBy?: string
}
/**
 * What waits in a session, the first one first, the same for everybody who sees it. `none`: its owner's Orca does not tell,
 * or nobody has asked it yet that knows how. `terminal`: what waits in there, only its agent knows. `away`: it is what was
 * seen last, as that Orca is not connected now. `waitsForOwner`: the owner stopped the agent, and what anybody else writes now waits until
 * they have it go on. `wentFirst`: what somebody just had go before the others, and is in; `of`: whose it was, if not theirs.
 * `more`: how many wait behind those that are listed. `outside`: the session goes on outside the chat that has these, as in a
 * terminal: they stay where they are, and what is written now goes there.
 */
export type Queue =
  | { kind: 'none' | 'reading' }
  | { kind: 'terminal'; entries: QueueEntry[] }
  | { kind: 'listed'; entries: QueueEntry[]; more?: number; outside?: true; paused: 'stopped' | 'failed' | 'restarted' | null; mayResume: boolean; wentFirst: { id: string; by: string; of: string | null }[]; away?: true; waitsForOwner?: true }
/** `before`, `after`: the message it is to stand beside; neither: first of all. `seen`: what `hold` answered, for whoever changes the words after it. */
export type QueueAsk = { id: string } & (
  | { act: 'now'; entry: string; version?: string }
  | { act: 'delete'; entry: string }
  | { act: 'move'; entry: string; before?: string; after?: string }
  | { act: 'hold' | 'renew' | 'release'; entry: string; editId: string }
  | { act: 'edit'; entry: string; editId: string; seen: string; text: string }
  | { act: 'resume' }
)
/**
 * `next`: the agent takes nothing right now, and the message stands first. `seen` and `text` answer a `hold`: what the message
 * says now. `lost`: nothing was done, as the message had gone in or was taken out, or says something else by now; `text` is why, in words.
 */
export type QueueDone = { done: string; seen?: string; text?: string } | { lost: 'gone' | 'changed'; text: string }
/**
 * Whether the agent of a session asks its owner before it does something. `mode`: Claude Code's own word for that, as it was
 * when somebody last said something in there; '' when nobody did since it was opened, or its computer does not say. Opened
 * anew, a session goes by what is set in Orca by then, which Orca does not tell. `inChat`: it is open in one of Orca's chats.
 */
export type Asking = { isOpen: boolean; mode: string; inChat?: boolean }
/**
 * `isRead`: only in what is asked for, of a session that is for the whole team: whether the agent that writes down the team's knowledge at night
 * may read it. Left out, it stays as it was, and that agent reads what nobody has said anything about.
 * `writers`: as well only asked for, of a session that is for the whole team: who of them may write into it, whatever `role` says.
 */
export type Access = { visibility: Visibility; role: Role; grants: Grant[]; writers?: string[]; isRead?: boolean }
/** `agent`: a kind; `shared`: not those that only their owner may open. A server from before does not go by either. */
/** `shelved`: those that are in a group. */
export type Filter = { search?: string; ownerId?: string; project?: string; agent?: string; running?: boolean; shared?: boolean; shelved?: boolean; limit?: number }

/**
 * A session in this person's own files. `id`: what it is called on the server once it is there, see `host/agents.mjs`. It
 * says `lastState` and `disconnected` only where the server, not a computer, was asked what it is at.
 */
export type OwnSession = Gist & Pick<Session, 'lastState' | 'disconnected' | 'grants'> & {
  id: string
  title: string
  state: SessionState
  updatedAt: number
  project?: string
  branch?: string
  /** set once it is on the team server */
  sharedId: string | null
  /** Only of one that is not shared: what the server calls what it still has of it, from when it stored sessions by itself. Its owner alone sees that, nothing brings it up to date, and they can delete it. */
  stored?: string
  visibility: Visibility
  role?: Role
  /** See `Session`. */
  earlier?: 'coming' | 'full'
  composer?: Composer
  /** Nobody but a program had it: `codex exec`, `claude -p`. */
  byProgram?: boolean
}
/**
 * A row of “我的”, of whichever agent. `hostId`: the computer whose program reads its conversation, so that it can be
 * shared, written into and opened there. null: that cannot be, as only Orca told of it, or nobody but a program had it. `here`: as of a
 * `Session`. `byBot`: one of Orca's bots ran it by itself, see `isBotRun`. `inChat`: only of one that runs in Orca now, as
 * far as that says: in one of its chats, or in a terminal. `ownId`: only of one that a computer's program has read and gives
 * to its owner: what to ask for it by where it is not on the server, see `unshared.ts`. `onlyOn`: only of one that a
 * program has read and that is not the one on the server, its computer: another one can have one of the same name. `hasTwin`:
 * the server has one of this name from another computer, and this is a copy that went on by itself. `isAt`: only of one that waits for its
 * owner: where Orca has it open, if that is the way there; null where another one is. `workspace`: the one that it is in, of the Orca
 * that has its computer; null when it is in none, and not there when nobody says. `space`: not there of one that only Orca told of and that is in none of its workspaces: of those it says no folder. `waitsFrom`: only of one that waits, as
 * `sessions.waiting` has it: since when. `noWay`: Orca cannot open it: its folder is `gone`, or `whole`, all of a disk or of what this
 * person has, which is not made a project of Orca's without them; and its agent goes on nowhere else. `isBranch`: it was split off
 * from another chat into one of its own.
 */
export type ListedSession = OwnSession & { agent: Agent; hostId: string | null; workspaceId?: string | null; here?: boolean; ownId?: string; onlyOn?: string; hasTwin?: true; isAt?: OpenAt | null; waitsFrom?: number; byBot?: true; inChat?: boolean; workspace?: InWorkspace | null; space?: Space; noWay?: 'gone' | 'whole'; was?: string[]; isBranch?: true }
/**
 * Where a session of one's own works, as its owner knows the place: the workspace of Orca's that it is in, or else the folder in
 * which it was begun. `folder`: that of the workspace, or the session's own, as its computer writes it. `project`: what that
 * workspace is of; not there of a folder that is in none.
 */
export type Space = { name: string; folder: string; project?: string }
/** A workspace of Orca's, as people know it. */
export type InWorkspace = { name: string; project: string; branch: string }
/** `unsaid`: the workspaces of which Orca did not say what waits there; null: it said it of none. */
export type WaitingHere = { sessions: ListedSession[]; unsaid: string[] | null }
/** Where in Orca something is open; no terminal: in a chat. */
export type OpenAt = { workspaceId: string; terminalId: string | null }
/** A session as Orca knows it, to open it there: the workspace that its folder is in, if any, its agent's kind, and its name in that agent's files. */
export type InOrca = { workspaceId: string | null; agent: string; sessionId: string }
/** In what a session is opened that is closed: in a chat of Orca's, where Orca has one for it, or in a terminal. */
export type Way = 'chat' | 'terminal'
/**
 * What there is to know of a session once it was opened, besides that it is in front. `said`: where it went on, if that is
 * not what was asked for, and what this person can do; empty when there is nothing to say. `isChat`: it is in one of
 * Orca's chats, and not in a terminal.
 */
export type InChat = { said: string; isChat: boolean }
/**
 * How it went to have the sessions of every agent listed by Orca, which knows those on the computer it runs on.
 * `more`: there may be older ones, which it does not give. `reading`: it is not done yet, and is told of when it is.
 * `elsewhere`: they are on another computer, of which it tells nothing. `old`, `not_allowed`, `failed`: why there are none.
 */
export type OrcaList = { kind: 'listed'; more: boolean } | { kind: 'reading' | 'elsewhere' | 'old' | 'not_allowed' } | { kind: 'failed'; why: string }
/**
/**
 * How it went to have the sessions of an agent read by the program on the computer. `unreadable`: how many there are that
 * the Node there is too old to read, as they are packed.
 * Otherwise why it listed none: `old_server`: the team server is from before it could take them, and would take them for
 * Claude's; `off`: whoever runs the server has turned that off; `no_database`: they are in a database, and the Node there
 * is too old to read one.
 */
export type AgentList = { kind: 'read'; unreadable: number } | { kind: 'old_server' | 'off' | 'no_database' }
/**
 * Newest first. `agents`: the kinds whose sessions the plugin reads there, so that they can be shared. `others`: how that
 * went, by the kind of each agent but Claude that has any there. `isOld`: the program there is from before it read those of
 * every agent. `isPart`: only the newest few, the others are still to be read. `isAlone`: the server had not answered yet, so which of these are shared is only as it said last, and nothing
 * at all where it never did. `allSince`: only where there may be more than are listed. Every session that was used since then is;
 * `computers.olderSessions` goes on from there, and gives some that are listed as well, as one list reaches further back
 * than the other: then more is known of them, as whether they can be shared. In what that gives, `updatedAt` is when a
 * session's file changed last, and the next batch goes on before the last one's.
 */
export type OwnList = { sessions: ListedSession[]; agents: string[]; others: Record<string, AgentList>; orca: OrcaList; isOld?: true; isPart?: true; isAlone?: true; allSince?: number }
/** Newest first. `more`: there are older ones still. `isPart`: those that Orca alone knows of may be missing, as it still looks for them: `computers.olderInOrca` has them. */
export type OlderList = { sessions: ListedSession[]; more: boolean; isPart?: true }
/**
 * `place`: what this person's Orca calls it, or `other:<hostId>` for one where another Orca of theirs runs, which this one
 * does not reach. `hostId`: only set for one that was connected once. `usedBy`: a colleague who has the same system account
 * there now. `outdated`: its program is not the one that the team server hands out now, so connecting it again brings that one.
 * `ownName`: what it calls itself, where its owner has given it another name. `seenAt`: when it was connected last; only
 * newer servers say. `needsFolder`: Orca has no folder open there, and without one it cannot be connected.
 * `reads`: only of this very one, while the server does not reach it: its sessions are read all the same.
 * `joinedAt`: when its login was made, by which one that signed in anew is told from one that was only switched on; servers from before do not say.
 */
export type Computer = { place: string; hostId: string | null; name: string; online: boolean; usedBy?: string | null; outdated?: boolean; ownName?: string; seenAt?: number; joinedAt?: number; needsFolder?: true; reads?: true }
/** `outdated`: see `Computer`. `here`: it is on this very computer. `hostId`: what the server calls the one that it is on. `reads`: only of one there, while that is not connected: a session that is only here can go on in it all the same. `isNew`: a folder that is none of Orca's yet, and is added when a session goes on there. */
export type WorkspaceChoice = { id: string; name: string; project: string; branch: string; computer: string; hostId?: string | null; ready: boolean; outdated?: true; here?: true; reads?: true; isNew?: true }

/** What a person wrote into a session and has not sent is kept in the plugin's storage under this and the session's id: by the panel, see `view/unsent.ts`. */
export const DRAFT = 'draft '

/** Stands in what a person said, on a line of its own, where a picture was: pictures are not uploaded. */
export const PICTURE = '［图片］'

/** Stands in the place of what a step gave, where it gave nothing. */
export const NO_OUTPUT = '（没有输出）'

/** Where a text stands in its conversation: in which record, and which block of it; `block` null: all that was said in it. */
export type TextPlace = { seq: number; item: string; block: number | null }
/**
 * What is missing at the end of a text on a page. `left`: so many characters, which `session.whole` gives for `of`.
 * `lost`: so many after those that its computer did not bring to the server, so that nobody can read them here.
 */
export type Cut = { left: number; lost: number; of: TextPlace }
/** `cut`: only of a text that a page has no more than the beginning of. */
export type Shortened = { text: string; cut?: Cut }

/**
 * `at`: when it was begun, by the clock of the session's computer, as every time in a conversation.
 * `command`: what it ran, all of it and nothing else; null when that is too long for a page. A step that ran none does not
 * say it. `failed`: it came to nothing. `refusal`: that was the owner's doing. With `words`, which is
 * what they told the agent, they did not allow it. Without any, they said no or pressed Esc: Claude Code writes the same of
 * both, so nobody knows whether it was begun.
 */
export type Call = { id: string; at: number; name: string; about: string; input: string; output: string; failed: boolean; command?: string | null; inputCut?: Cut; outputCut?: Cut; refusal?: { words: string } }
export type Step = { kind: 'text'; at: number; failed?: NoAnswer } & Shortened | { kind: 'calls'; calls: Call[] }
/** Why the agent gave no answer; the text beside it is what its program said of that. `why`: see `noAnswerIn` in no-answer.mjs, null where only that text tells. `resetsAt`: when there is something to use again. */
export type NoAnswer = { why: string | null; resetsAt: number | null }
/**
 * What someone said and what the agent did about it; `earlier` is the end of a turn that began on an older page;
 * with `moved` nobody said anything: `text` is that the session goes on in another workspace. `by`:
 * who wrote it into the session through the team; `text` is their words then, without their name in front. What has
 * none, the session's owner typed there.
 */
export type Turn = { id: string; from: 'person' | 'program' | 'summary' | 'earlier' | 'anew' | 'moved'; at: number; steps: Step[]; by?: Person } & Shortened
/** `turns` are newest first; `before` leads to the older ones. */
/** `isComing`: nothing more is there yet of what was said before, and its computer still brings it. */
export type Page = { turns: Turn[]; before: number | null; isComing?: true }

/**
 * `mine`: one of this person's own sessions is among those that changed. `jobs`: something that takes long began, ended or
 * was read. `agents`: Orca has something new to list of the sessions on this computer. `page`: one of the pages beside 会话
 * has something new; `about` is its own word for what. `isEarlier`: more of what was said before is there, and nothing new.
 */
export type Change = { what: 'status' | 'computers' | 'jobs' | 'agents' } | { what: 'sessions'; mine: boolean } | { what: 'items'; sessionId: string; isEarlier?: true } | { what: 'queue'; sessionId: string } | { what: 'page'; page: string; about?: string }

/**
 * What a computer counted in the folder of a session, see `host/code.mjs`: files that are not committed, commits that
 * no remote has, and whether the branch was pushed. null: it could not count that, which is not none. A program from
 * before commits were counted says nothing of them.
 */
export type Counted = { changed: number | null; unpushed?: number | null; pushed?: 'before' | 'never' | 'nowhere' | 'outside' | null }
/** No id: nothing is shared. A plugin from before had its owner asked first at times, and what came of that can still be kept. */
export type Shared = { id: string | null } & Counted
/**
 * What whoever goes on with a session does not get with it: `pictures` never left the computer that it is from, and `cut` texts
 * and results are there with their beginning only. `hasEarlier`: it was compacted, and its agent has only a summary of what was before.
 */
export type LeftBehind = { pictures: number; cut: number; hasEarlier: boolean }
/**
 * `handedOff`: only where an agent began anew with it; of one that goes on as it is, which Orca opened, there is nothing more to say.
 * `place`: the session that it goes on in and its computer, or the chat or terminal of one that has no name yet, as far as that is known.
 * `opened`: in what it goes on; null when Orca did not say. `said`: where that is not as it was asked for, and why; a sentence without its end.
 */
export type TakenOver = { warnings: string[]; handedOff?: HandedOff; opened?: Way | null; said?: string; place?: { session: InOrca; hostId: string } | { chat: string } | { terminalId: string; workspaceId: string } }
/**
 * `began`: `yes`, Orca saw the agent work, or its chat took the prompt; `unsure`, it is open and nobody saw it begin, so
 * it may not have got its prompt, or it is not known whether it is open; `ended`, it is gone again, and its terminal shows why; `no`, Orca did not start it. `prompt`: for whoever
 * has to give it to the agent themselves, so not after a `yes`.
 */
export type HandedOff = { agent: Agent; began: 'yes' | 'unsure' | 'ended' | 'no'; prompt?: string }

/**
 * What takes long, and what is asked for: sharing a session, continuing one in a workspace, connecting a computer, and
 * writing into a session (`now`: before all that waits). `title` names the session or the computer for whoever reads later what became of it. A message
 * has its `messageId` from where it was written: under the same one it is the same message however often it is sent, and is
 * typed once; the same words under another one are another message.
 * A session is gone on with by Claude, in a terminal, where nothing else is asked for.
 */
export type Work =
  | { kind: 'share'; title: string; hostId: string; sessionId: string; access: Access }
  | { kind: 'takeOver'; title: string; id: string; workspaceId: string; agent?: Agent; way?: Way; setup?: Setup }
  | { kind: 'connect'; title: string; place: string }
  /** `thread`: of its session. `ago`: it is sent once more, so many ms after a first time of which nobody knows what became of it. */
  | { kind: 'say'; title: string; id: string; text: string; messageId: string; now?: boolean; thread?: string; ago?: number }
export type WorkResult = { share: Shared; takeOver: TakenOver; connect: null; say: Delivery }
/**
 * One thing the worker is doing or has done, kept until the panel says that this person has read what became of it: the
 * panel may be closed meanwhile. `about`: what it is done to; the same is not done to the same thing twice at once.
 * A failure of the kind `unsure`: nobody knows whether it was done. `read`: this person has read what became of it, and
 * the worker keeps it all the same: a message that did not surely arrive, whose words are nowhere else.
 * `waits`: a message that has not left, as Claude is at work there and may ask its owner something: it is sent once Claude
 * rests, and can be taken back until then. `away`: the server cannot be reached; it is sent as soon as that is there
 * again. Or the server has only just started, and the computer of the session has not come back to it yet: it is sent as
 * soon as that has. With `waits` it has surely not left; without, it may have arrived. `asks`: the server is there again, and is
 * being asked what became of one that may have; it goes in now if it had not, and never twice. `behind`: another one into
 * the same session goes first; it has not left, and can be taken back.
 * `step`: how far connecting a computer is.
 */
export type Job = {
  id: string
  about: string
  work: Work
  startedAt: number
  state: 'running' | 'done' | 'failed'
  step?: ConnectStep
  endedAt?: number
  result?: WorkResult[Work['kind']]
  failure?: Failure
  read?: boolean
  waits?: boolean
  away?: 'server' | 'computer'
  asks?: boolean
  behind?: boolean
}

/** What the team's list is made of. `active`: every session that is open somewhere, however long ago it was used. */
/** A group into which the team puts its sessions. `by`: who made it; `canChange`: whether this person may name it anew and take it away. On a server from before each has their own ones, and it says neither. */
export type Shelf = { id: string; name: string; by?: string; canChange?: boolean }
/** `shelves`: not there where the server has none. `shelved`: the sessions in them, under the same person, project and agent. */
export type TeamView = { people: Colleague[]; projects: string[]; sessions: Session[]; active: Session[]; shelves?: Shelf[]; shelved?: Session[] }
/** All that the panel shows first. `team`: null for someone who has not joined; a failure when the server could not be asked. */
export type Opening = { status: Status; jobs: Job[]; team: Answer<TeamView> | null }

declare module 'orca' {
  interface PluginRequests {
    /** One answer for all the panel shows first, and again whenever the team's list is read anew. */
    'panel.open': { input: { filter: Filter }; output: Answer<Opening> }
    /** What the panel was told the last time that it asked for each of these, at once: see last-read.ts. null: nothing is known of it. */
    'last.read': { input: { those: { name: string; input?: unknown }[] }; output: Answer<({ value: unknown } | null)[]> }
    'jobs.list': { output: Answer<Job[]> }
    /** Answers at once, with the job that goes on from now; with the one that runs already, when the same is being done. */
    'jobs.start': { input: Work; output: Answer<Job> }
    /** This person has read what became of it. `takenBack`: of a message that did not surely arrive, they have the words again or do not want to send them; only then it goes. */
    'jobs.dismiss': { input: { id: string; takenBack?: true }; output: Answer<null> }
    /** Takes back a message that still waits; one that has left is not touched. */
    'jobs.stop': { input: { id: string }; output: Answer<null> }

    'team.status': { output: Answer<Status> }
    /** `connect`: false to join without connecting this computer; the work `connect` with the place `local` does that later. */
    'team.join': { input: { server: string; name: string; code: string; as?: string; connect?: boolean }; output: Answer<Status> }
    /** Whose login a code gives; null: it is for somebody new, or nobody can tell. The `id` is what `team.join` gets as `as` once they have said that it is theirs. */
    'team.checkCode': { input: { server: string; code: string }; output: Answer<{ id: string; name: string } | null> }
    /** Whether a team server answers at this address; nothing of who asks, and no code, goes there. */
    'team.reaches': { input: { server: string }; output: Answer<true> }
    /** What they say to `Status.unsure`. If it is not theirs, nothing is done with it. */
    'team.settle': { input: { isMine: boolean }; output: Answer<Status> }
    'team.leave': { output: Answer<Status> }
    'team.people': { output: Answer<Person[]> }
    'team.members': { output: Answer<Member[]> }
    /** For administrators, before they remove somebody. */
    'team.goesWith': { input: { userId: string }; output: Answer<GoesWith> }
    'team.log': { output: Answer<LogEntry[]> }
    /** `goes`: what `team.goesWith` said, as whoever does this has read it: where it is not so any more, nobody is removed. `keepsInvitations`: those that they made as an administrator let people in as before; `keepsWayIn`: so does the one by which they came in themselves. Else these are called off as well. */
    'team.removeMember': { input: { userId: string; goes: GoesWith; keepsInvitations?: boolean; keepsWayIn?: boolean }; output: Answer<null> }
    /** Under another name, for everybody. */
    'team.rename': { input: { name: string }; output: Answer<null> }
    /** For administrators: the pages that the team has, and which of them are turned off. */
    'team.pages': { output: Answer<TeamPage[]> }
    'team.turnPage': { input: { name: string; isOn: boolean }; output: Answer<null> }
    /** For administrators: where a browser opens the page of the server for them, already signed in. It works once, for a minute. */
    'team.adminPage': { output: Answer<{ address: string }> }
    'team.promote': { input: { userId: string }; output: Answer<null> }
    /** An administrator is a member like the others again; it may be oneself. Fails for the only one there is. */
    'team.demote': { input: { userId: string }; output: Answer<null> }
    'team.invitations': { output: Answer<Invitation[]> }
    'team.callOff': { input: { id: string }; output: Answer<null> }
    /** A code for a member whose login is lost, or for someone who left to come back with. */
    'team.relogin': { input: { userId: string }; output: Answer<{ server: string; code: string }> }
    /** With `self`, a code for signing in on another computer of one's own. `hasPage`: the server has a page for whoever gets it, and the address of that is all they need. `installFrom`: for a colleague, where they get the plugin; not there where nobody knows it. `id`: of an `Invitation`; whatever has none works once. */
    'team.invite': { input: { self: boolean }; output: Answer<{ server: string; code: string; hasPage: boolean; installFrom?: InstallFrom; id?: string }> }

    'computers.list': { output: Answer<Computer[]> }
    /** This very one, of which no server need be asked. */
    'computers.here': { output: Answer<Computer> }
    'computers.disconnect': { input: { hostId: string }; output: Answer<null> }
    /** Those of every agent, as far as Orca lists them. */
    /** `soon`: of this computer, at once, also when the server does not answer: see `OwnList`. */
    'computers.allSessions': { input: { hostId: string; soon?: boolean }; output: Answer<OwnList> }
    /** Of that computer the sessions last used before `before` (milliseconds), at most `limit`. */
    'computers.olderSessions': { input: { place: string; before: number; limit: number }; output: Answer<OlderList> }
    /** All of that computer that were last used before then and that Orca alone knows of. It waits for Orca, which can take a while. */
    'computers.olderInOrca': { input: { place: string; before: number }; output: Answer<ListedSession[]> }
    /** Goes to where it runs; one that is closed is opened, in a chat if nothing else is asked for. A failure says why not, and what can be done. */
    'session.openInOrca': { input: InOrca; output: Answer<InChat | null> }
    /** Brings the terminal to the front in which a session waits for this person, or where that is not known, its workspace. Fails when it does not wait there any more. */
    'session.goTo': { input: OpenAt & Pick<InOrca, 'agent' | 'sessionId'>; output: Answer<null> }
    /** This person's own sessions that wait for them now, in whichever list they are or in none; nothing of them goes to the team server. */
    'sessions.waiting': { output: Answer<WaitingHere> }
    /** `soon`: without looking anew for folders of the project that Orca does not have, which reads all sessions of this computer; what was found the last time is there. */
    'workspaces.list': { input: { project: string; soon?: true }; output: Answer<WorkspaceChoice[]> }
    /** Those that Orca can start there. Takes a moment: Orca looks for each on that computer. */
    'workspaces.agents': { input: { workspaceId: string }; output: Answer<InstalledAgent[]> }
    /** With which models Orca can start an agent there; none where nothing can be chosen. The first time takes long: Orca may start the agent to ask it. */
    /** null: its computer or the server is from before, and does not say. */
    'session.leftBehind': { input: { id: string }; output: Answer<LeftBehind | null> }
    'workspaces.models': { input: { workspaceId: string; agent: string }; output: Answer<Model[]> }

    'sessions.list': { input: Filter; output: Answer<Session[]> }
    /** null once it is no longer shared */
    /** With `thread`, one that is not there any more is looked for under the id that it has since it was shared anew. */
    'session.get': { input: { id: string; thread?: string }; output: Answer<SessionDetails | null> }
    /** Of one of this person's own sessions. */
    'session.asking': { input: { hostId: string; sessionId: string }; output: Answer<Asking> }
    /** Before it is shared: what of the code in its folder whoever goes on with it would not have. null: its computer does not say. */
    'session.code': { input: { hostId: string; sessionId: string }; output: Answer<Counted | null> }
    'session.page': { input: { id: string; before?: number }; output: Answer<Page> }
    /** All of a text of which a page has the beginning, or as much as Orca lets a panel be told at once. */
    'session.whole': { input: { id: string; of: TextPlace }; output: Answer<Shortened> }
    /** Puts one of this person's sessions on the server; says what was left out and what is not committed. `confirmed`: see `Shared`. The panel begins it as a job. */
    'session.share': { input: { hostId: string; sessionId: string; access: Access }; output: Answer<Shared> }
    /** `decision`: that on which this one is based, as `session.get` gave it. When there is a newer one, nothing is saved: `changed`. */
    'session.setAccess': { input: { id: string; access: Access; decision?: number }; output: Answer<null | 'changed'> }
    /** `ifPrivate`: only if nobody else may see it still, as its owner was told when they were asked. */
    'session.remove': { input: { id: string; ifPrivate?: true }; output: Answer<null> }
    /** What waits in it. Whoever goes on looking asks again every 30 seconds, and hears of every change meanwhile. */
    'session.queue': { input: { id: string }; output: Answer<Queue> }
    'session.queueAct': { input: QueueAsk; output: Answer<QueueDone> }
    /** Brings one of this person's own sessions to the front in Orca, and opens it first if it is closed. */
    'session.show': { input: { hostId: string; sessionId: string }; output: Answer<InChat | null> }
  }
  interface PluginPanelEvents {
    changed: Change
  }
}
