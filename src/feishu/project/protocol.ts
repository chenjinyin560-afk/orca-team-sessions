/**
 * Feishu Project, between the panel and its worker: spaces, their iterations, the defects under those, and who is told
 * when one changes. All of it is read and written with this person's own login, on the computer that Orca runs on. The
 * team server hears only what telling others needs, see `rounds.ts`: never what a defect says or what was commented.
 *
 * A defect is known by the key of its space and its number. A person is known by the key that Feishu Project has for them.
 */
import type { Agent, Answer, Failure, InOrca, Person } from '../../protocol'

export type InFeishu = { key: string; name: string }
/** `about`: their address, or their name in English: by that, two who are called the same can be told apart. */
export type FoundPerson = InFeishu & { about?: string }
/** `simple`: the word for it in links. */
export type Space = { key: string; name: string; simple: string }
export type DefectRef = { space: string; number: string }

/**
 * Whether this person is signed in to Feishu Project on this computer; `login`: a name for this one time, which what they
 * write is kept and asked for by. `none`: there is no tool for it here, `getting`: it
 * is being fetched. `asked`: they have to agree in the browser, at `address`; that is asked for until `until`. `over`: they
 * were signed in, and that has run out. `unreachable`: nobody can tell now, and what was read before stays.
 */
export type Account =
  | { is: 'in'; me: InFeishu; login: string; since?: number }
  | { is: 'none' | 'out' | 'over'; why?: string }
  | { is: 'getting' }
  | { is: 'asked'; address: string; code: string; until: number }
  | { is: 'unreachable'; failure: Failure }

/** `chosen`: those whose iterations are listed. `others`: more that this person was in lately. */
export type Spaces = { chosen: Space[]; others: Space[] }

/** `open` and `mine`: how many of its defects are not done, and how many of those wait for this person. `total`: where the space counts them. */
export type Iteration = {
  space: string; id: string; name: string; state: string; isDone: boolean; doneOn: string; open: number; mine: number; total: number | null; link: string
}
/** `at`: when it was read. `failed`: of these spaces nothing is among them, and why not. */
export type Iterations = { spaces: Space[]; iterations: Iteration[]; me: InFeishu; at: number; failed?: { space: Space; why: string }[] }

/**
 * One row in the list of an iteration. People go by their key; what they are called is in `people` of the list. `state` is
 * what the space calls it, and `isDone` whether nobody has to do anything about it any more. `isBack`: it was sent back.
 */
export type Defect = {
  number: string; title: string; state: string; isDone: boolean; isBack: boolean; severity: string; priority: string
  waits: string[]; fixers: string[]; reporter: string; updatedAt: number; link: string
}
/**
 * An agent that somebody handed a defect to. `state`: what its session was at when its computer said so last. `title` and
 * `sharedId`: only where whoever asks can open that session on the team server. To one's own, `hands.show` leads.
 */
export type AtWork = { number: string; who: Person; isMine: boolean; agent: Agent; at: number; state: 'working' | 'waiting' | 'idle' | 'closed'; title?: string; sharedId?: string }
/** `states`: what the space calls them, in its order. `group`: the chat in Feishu that the iteration has. `more`: there are more than are read. */
export type Defects = {
  space: string; iteration: string; defects: Defect[]; people: Record<string, string>; states: string[]; severities: string[]
  work: AtWork[]; group: string | null; me: InFeishu; at: number; more: boolean
}

/** `isFixer`: whoever repairs it, whatever the space calls that; the one role that can be changed here. */
export type Role = { name: string; people: InFeishu[]; isFixer?: true }
/** Something to download with this person's login: `address` is what Feishu calls it, and nothing that a page can open. */
export type Attached = { name: string; address: string; bytes?: number }
/** `text`: Markdown as Feishu gives it, with its notes about pictures and mentions; see `rich-text.ts`. */
export type Comment = { id: string; by: InFeishu; at: number; text: string; file?: Attached }
/** What stands on a defect. `mark`: tells one state of `note` from another. `canEdit`: the space has such a field. `facts`: its other fields, as words. */
export type DefectPage = DefectRef & {
  link: string; title: string; state: { key: string; name: string }; isDone: boolean; isBack: boolean; severity: string; priority: string
  waits: InFeishu[]; roles: Role[]; iteration: { id: string; name: string } | null; group: string | null
  note: string; noteMark: string; canEdit: boolean; facts: { name: string; value: string }[]; files: Attached[]
  updatedAt: number; sentBack: number; me: InFeishu; work: AtWork[]
  /** What this space has of the things that can be changed besides the status and the text. */
  can: Changeable[]
}
/** The oldest first. `more`: there are older ones, which only Feishu shows. */
export type Comments = { comments: Comment[]; more: boolean }
/** One line of what was changed, by whom; what programs filled in is left out. */
export type HistoryLine = { at: number; by: InFeishu | null; text: string }
/** The newest first. `more`: there is so much that the last changes are not among them. */
export type History = { lines: HistoryLine[]; more: boolean }

/** What a status asks for before a defect can go there. `isNeeded`: Feishu refuses it otherwise. `kind` `other`: that can only be filled in in Feishu. */
export type Ask = {
  key: string; name: string; isRole: boolean; isNeeded: boolean
  kind: 'text' | 'choice' | 'person' | 'iteration' | 'other'; choices?: { id: string; name: string }[]
  /** What is filled in already, for this person to change. */
  value?: string
}
export type Move = { id: string; to: { key: string; name: string } }
/** Where a defect can go now, as Feishu says of this one: the most used first. */
export type Moves = { from: { key: string; name: string }; moves: Move[] }
/** `value`: words, the id of a choice or of an iteration, or the key of a person. */
export type Filled = { key: string; isRole: boolean; kind: Ask['kind']; value: string }
/**
 * `raced`: somebody else was faster, and it was not changed. `refused`: Feishu did not let this person; `waits`: whose turn
 * it is. `half`: what was filled in is there, and the status was not changed.
 */
export type Moved =
  | { outcome: 'moved'; to: string; waits: InFeishu[] }
  | { outcome: 'raced'; by: InFeishu | null; at: number | null; to: string }
  | { outcome: 'refused' | 'half'; why: string; waits: InFeishu[] }

/** `raced`: somebody changed it since it was read, and nothing was written. `added` and `gone`: lines that are new, and that are no longer there. */
export type NoteSaved =
  | { outcome: 'saved'; note: string; mark: string }
  /** It was added, and is not there any more: somebody who saved at the very same time did not have it before them. */
  | { outcome: 'lost'; by: InFeishu | null; at: number | null; note: string; mark: string }
  | { outcome: 'raced'; by: InFeishu | null; at: number | null; note: string; mark: string; added: string; gone: string }
/** `cleaned`: nothing was written, as there were passwords in it; `text` is without them. */
export type Said = { outcome: 'written'; told: string[] } | { outcome: 'cleaned'; text: string; removed: number }
/** A picture that this person put into a comment and has not sent. `id`: the name of its file on this computer. */
export type Pasted = { id: string; name: string; type: string; bytes: number }
/** Of one that is too large for Orca to bring to the worker at once. `from`: so many bytes of it are there already. */
export type PastedPiece = Pick<Pasted, 'id' | 'type' | 'bytes'> & { from: number; data: string }
export const LARGEST_PICTURE = 10 * 1024 * 1024
/** What this person has written on a defect and not sent: a comment, whom it speaks to, and its pictures; and what is to go under the 备注. */
export type Unsent = { text: string; mentions: InFeishu[]; pictures: Pasted[]; addition: string }

/** What can be changed on a defect besides its status and its 备注. */
export type Changeable = 'severity' | 'priority' | 'fixer'
/** How it is now, and what it can be. `people`: somebody is looked for by name; `options` are those who have to do with the defect. */
export type Choices = { what: Changeable; name: string; now: { id: string; name: string }[]; options: { id: string; name: string }[]; isPerson: boolean }
/** As with a status, see `Moved`. `now`: what it is by now. */
export type Changed =
  | { outcome: 'changed'; now: string; waits: InFeishu[] }
  | { outcome: 'raced'; by: InFeishu | null; at: number | null; now: string }
  | { outcome: 'refused'; why: string; waits: InFeishu[] }

/** A piece of a file, in base64. `next`: where the next one begins; null after the last. */
export type Piece = { type: string; data: string; next: number | null }

/** What a defect is about for `hand-to-session.ts`: by this its session is found again. */
export const aboutDefect = (number: string): string => `defect ${number}`

/** One of this person's sessions, to be told of an iteration. It is known on this computer alone: the team server hears that there is one, and not which. `readers`: how many others it is shared with, who read what goes into it. `usedAt`: when it was used last. `computer`: which one it is on, where that is another one than this. */
export type OwnPlace = InOrca & { hostId: string | null; title: string; agentName: string; readers?: number; project?: string; usedAt?: number; computer?: string }
/** Who is told of what happens in an iteration. */
export type SubKind = 'session' | 'group' | 'webhook'
/** `new`: it is somebody's turn who was not before. `reopen`: it was sent back. `note`: its text was changed. `made`: there is a new one. */
export type What = 'new' | 'reopen' | 'state' | 'comment' | 'note' | 'made'
/** What the agent of a session does with it: `tell` says what it is and does nothing about it; `fix` begins to repair what was given to this person or sent back to them, and tells of the rest. */
export type SessionMode = 'tell' | 'fix'
/** All that happened to one defect and did not get into its session. `isUnsure`: nobody knows whether it did, and it does not go by itself again; what surely did not is tried again, and `why` says what was in the way. */
export type NotIn = { number: string; title: string; isUnsure: boolean; why: string }
/** How long after the last time something is said again to a group or an address, in minutes. */
export const EVERY = [5, 30, 60] as const
/**
 * One of this person's own. `session`: only where it was chosen on this computer. `address`: only as
 * much of it as tells it from another. `chat`: a group in Feishu; null: the bot says it to whoever set it up alone. `bot`: the one that says it; without one, whichever of theirs is in the group. `every`: not from a server of before. `isUnsure`: nobody knows whether what was sent last got there.
 */
export type Sub = {
  id: string; kind: SubKind; on: boolean
  what: What[]; everyones: boolean; merged: boolean; mode: SessionMode
  session?: OwnPlace
  notIn?: NotIn[]
  chat?: string | null; bot?: string; every?: typeof EVERY[number]; address?: string; isFeishu?: boolean
  last: { at: number; count: number; isUnsure?: true } | null
  failed: { since: number; why: string; missed: number } | null
}
export type Change = {
  id: string; number: string; title: string; what: What; at: number; by: InFeishu | null; from: string; to: string; waits: InFeishu[]; isDone: boolean; isMine: boolean; link: string
}
/** A group, and a bot of this person's that is in it: one with two of them is there twice. A server of before does not say which bot. */
export type ToldGroup = { chat: string; name: string; people?: number; bot?: { id: string; name: string } }
/** A bot of this person's that is on. `isKnown`: it knows this person in Feishu, and can say something to them alone. */
export type ToldBot = { id: string; name: string; isKnown: boolean }
/** `readAt`: when somebody's computer read this iteration last; null before the first time. `isAwake`: one does so now. `isOver`: the iteration is, and is looked at no longer. `groups`: the chats in Feishu that a bot of this person's is in; null while there is none that could say anything there. */
export type Told = { subs: Sub[]; changes: Change[]; readAt: number | null; isAwake: boolean; isOver: boolean; groups: ToldGroup[] | null; bots?: ToldBot[] }
/** One of this person's sessions, by its name in the files of its agent (`sourceId`), and the iteration that it follows. `hostId`: the computer it is on. */
export type Following = { sourceId: string; hostId: string | null; space: string; iteration: string; name: string }
/** What was set anew on one of them. */
export type SubEdit = Partial<Pick<Sub, 'on' | 'what' | 'everyones' | 'merged' | 'mode' | 'chat' | 'bot' | 'every' | 'session'>>
/** Why an address was not taken after it was tried. `sign`: it wants its key. `word`: a word that it asks for is not in what is sent. `inner`: it is inside the company's network, and an administrator has not allowed it. */
export type HookTried = { taken: true; id: string; key?: string } | { taken: false; why: 'sign' | 'word' | 'address' | 'inner' | 'other'; text: string; host: string }

/**
 * What a new defect is made of, as far as somebody else has it already. `about`: what it is about, the same each time and
 * nobody else's, as 'pit 12': of one thing there is one defect, whoever makes it. Left out, it is one like any other.
 */
export type NewDefect = { about?: string; title?: string; note?: string; space?: string; iteration?: string; fixer?: { key?: string; name: string }; severity?: string }
/** The card, filled in. `asks`: what the space wants to know besides, each with what is likely. */
export type Draft = {
  space: string; title: string; note: string; iteration: string; iterations: { id: string; name: string }[]; severity: string; severities: { id: string; name: string }[]
  fixer: InFeishu | null; people: InFeishu[]; asks: Ask[]; made: Made | null; me: InFeishu
}
/** A defect that was made for something. `stage`: `open` until it is done, `again` when it came back. `isHidden`: there is one, and this person cannot see it in Feishu, so that nothing of it is said. */
export type Made = DefectRef & { about: string; title: string; link: string; state: string; stage: 'open' | 'again' | 'closed'; waits: InFeishu[]; by: Person; at: number; isHidden?: true }


/** Where the list of an iteration is. */
export type InIteration = { space: string; iteration: string }

declare module 'orca' {
  interface PluginRequests {
    /** `anew`: asks the tool, and does not go by what it said a moment ago. */
    'feishu.project.account': { input: { anew?: boolean }; output: Answer<Account> }
    /** Fetches the official tool into the plugin's own folder. Answers at once; how it goes is in the account. */
    'feishu.project.getTool': { output: Answer<Account> }
    'feishu.project.signIn': { output: Answer<Account> }
    'feishu.project.stopSignIn': { output: Answer<Account> }
    'feishu.project.signOut': { output: Answer<Account> }

    'feishu.project.spaces': { output: Answer<Spaces> }
    /** By its name, or by any link into it. */
    'feishu.project.findSpace': { input: { typed: string }; output: Answer<Space> }
    'feishu.project.chooseSpaces': { input: { spaces: Space[] }; output: Answer<Spaces> }
    'feishu.project.iterations': { input: { anew?: boolean }; output: Answer<Iterations> }
    'feishu.project.defects': { input: InIteration & { anew?: boolean }; output: Answer<Defects> }
    'feishu.project.defect': { input: DefectRef; output: Answer<DefectPage> }
    'feishu.project.comments': { input: DefectRef; output: Answer<Comments> }
    'feishu.project.history': { input: DefectRef; output: Answer<History> }
    'feishu.project.piece': { input: DefectRef & { address: string; from: number }; output: Answer<Piece> }
    'feishu.project.people': { input: { space: string; name: string }; output: Answer<FoundPerson[]> }

    'feishu.project.moves': { input: DefectRef; output: Answer<Moves> }
    'feishu.project.asks': { input: DefectRef & { to: string; moveId: string }; output: Answer<Ask[]> }
    'feishu.project.move': { input: DefectRef & { from: string; move: Move; filled: Filled[]; asIs?: boolean }; output: Answer<Moved> }
    /** `mark`: that of the note that it is made from. With `add`, `text` goes under what is there by then, with a name and the time, whatever `mark` says. */
    'feishu.project.saveNote': { input: DefectRef & { login: string; way: 'add' | 'edit'; text: string; mark: string; asIs?: boolean }; output: Answer<NoteSaved> }
    /** `mentions`: whoever is spoken to with an @ in it; Feishu tells them. `asIs`: what looks like a password stays. Once it is there, it is not kept here any more. */
    'feishu.project.say': { input: DefectRef & { login: string; text: string; mentions: InFeishu[]; pictures?: Pasted[]; asIs?: boolean }; output: Answer<Said> }
    /** What this person wrote on it before and has not sent. `login`, here and below: whose that is; once that login is over, nobody gets it. */
    'feishu.project.unsent': { input: DefectRef & { login: string }; output: Answer<Unsent | null> }
    'feishu.project.keepUnsent': { input: DefectRef & { login: string; unsent: Unsent }; output: Answer<null> }
    'feishu.project.putPicture': { input: PastedPiece & { login: string }; output: Answer<null> }
    'feishu.project.ownPicture': { input: { login: string; picture: Pasted; from: number }; output: Answer<Piece> }

    'feishu.project.choices': { input: DefectRef & { what: Changeable }; output: Answer<Choices> }
    /** `from`: what this person saw; `to`: what it is to be afterwards, ids of options or keys of people. */
    'feishu.project.change': { input: DefectRef & { what: Changeable; from: string[]; to: string[] }; output: Answer<Changed> }

    /** What the card for a new defect has in it when it opens. */
    'feishu.project.draft': { input: NewDefect; output: Answer<Draft> }
    /** Makes it, in this person's name. `asIs`: as with a comment; without it, what has a password in it fails with the kind `password`, as it does in `saveNote`. The kind `unsure`: it may be there all the same. */
    'feishu.project.create': { input: { about?: string; space: string; title: string; note: string; iteration: string; severity: string; fixer: InFeishu | null; filled: Filled[]; asIs?: boolean }; output: Answer<Made> }
    /** Which of these have a defect already. */
    'feishu.project.made': { input: { abouts: string[] }; output: Answer<Made[]> }


    /** Those of this person's sessions that could be told of an iteration, the likeliest first. `follows`: the name of the iteration that one is told of already. */
    'feishu.project.sessions': { output: Answer<(OwnPlace & { follows?: string })[]> }
    'feishu.project.told': { input: InIteration; output: Answer<Told> }
    'feishu.project.setSub': { input: InIteration & { name: string; id: string | null; kind: SubKind; edit: SubEdit }; output: Answer<Told> }
    /** Sends something to try an address, and keeps it once that arrived. `allow`: an administrator says that it may be inside. */
    'feishu.project.addHook': { input: InIteration & { name: string; address: string; key?: string; allow?: boolean }; output: Answer<HookTried> }
    /** One that is off is not there any more. */
    'feishu.project.removeSub': { input: { id: string }; output: Answer<Told> }
    /** Says something that tells what it would look like. */
    'feishu.project.trySub': { input: { id: string }; output: Answer<null> }
    /** All that did not get there, once more. */
    'feishu.project.sendAgain': { input: { id: string }; output: Answer<null> }
    /** By which whoever gets what is sent to an address can tell that it is from us; null of a group of Feishu's. */
    'feishu.project.signKey': { input: { id: string }; output: Answer<string | null> }
    'feishu.project.lastSent': { input: { id: string }; output: Answer<{ at: number; text: string } | null> }
    /** Told of anew (`about: 'following'`) once another session follows one, or none does any more. */
    'feishu.project.following': { output: Answer<Following[]> }
    /** What may be in the session of a subscription, or did not get in: `again`, it goes there now; else it is let go. */
    'feishu.project.settle': { input: { subId: string; number: string; again: boolean }; output: Answer<null> }
  }
}
