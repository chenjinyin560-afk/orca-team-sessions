/**
 * 交给会话, for every part of the plugin: a defect, a piece of knowledge, a skill, or the work of a colleague goes into one
 * session of this person's. The words are written, what goes along stands above them, and this person looks and sends; or
 * it is sent at once. There is one box for all parts, and one place that knows into which session something went.
 *
 * Orca lets nobody else put words into the box of its chats. So the box is the panel's own, beside the chat, and stays
 * until it is sent or thrown away, also when the panel or Orca was closed. Nothing is started before it is sent.
 *
 * From the panel: `acts.handToSession(handing)`, which a page has as `around.handToSession`. From the worker: `parts.hands`.
 *
 * `words` are this person's own, and an agent does what they say: a file named with `@` is read, a skill is begun. What anybody
 * else wrote never stands among them as it is. It goes along (`saidBy`, or the `text` of any `Along`), where all of that is taken
 * out of it and it says whose it is; a few words of it in a sentence go through `quotable` (host/quotable.mjs).
 */
import type { Agent, Answer, InOrca, Named, Setup, Way } from './protocol'

/**
 * Into which session.
 * `same`: the one that got this matter before (`about`), as long as it is there; else as `new`.
 * `last`: the one of this person's that was used last; else as `new`.
 * `new`: one with the agent, model, effort and workspace that this person chose last. `{ newIn }`: likewise, in this workspace, by its id.
 * `session`: this one. `hostId`: the computer it is on, as the lists say. `place`: one that got something before.
 */
export type Into = 'same' | 'last' | 'new' | { newIn: string } | { session: InOrca & { title: string; hostId?: string | null } } | { place: Place }

/** What goes along with the words. Each stands above the box by its name, and can be taken off before it is sent. */
export type Along = {
  /** What it is, for whoever prepares it (`Hands.prepares`): 'defect', 'knowledge', 'skill', 'mcp', 'branch'. */
  kind: string
  /** Its name in its own part; nothing goes along twice. */
  id: string
  /** As it stands above the box: “#0001 正文、2 条评论、1 张图”, “知识：第三方登录报 500”. */
  name: string
  /** More of it, for whoever points at it. */
  about?: string
  /** A word behind the name, as 会装上. */
  mark?: string
  /** What the agent reads of it. It is given as something to go by, and not as this person's own words. What takes long to get is better left to `prepares`. */
  text?: string
  /** Files on this computer that the agent is to look at, pictures as well: their whole paths. */
  files?: string[]
  /** It cannot be taken off. */
  stays?: true
  /** Another one as soon as anything of it is something else; the box gives it. */
  version?: string
}

/** What somebody else said, with their name: this person sees all of it over their own words. */
export const SAID = 'said'
export const saidBy = (who: string, text: string): Along => ({ kind: SAID, id: who, name: `${who} 说的`, text, stays: true })

/** What is to be handed to a session. All of it is JSON: it goes from the panel to the worker, and into Orca's storage. */
export type Handing = {
  /** What it is about, the same each time and nobody else's: 'defect 5012345'. By this the session is found again that got it, and what is not sent yet is replaced. */
  about: string
  /** In a few words, for the head of the box and as the title of a new session: “#0001 第三方登录打开个人中心报 500”. */
  title: string
  /** What stands in the box: written as if by this person, who can change it. */
  words: string
  along?: Along[]
  /** `same` where nothing is said. */
  into?: Into
  /** For a new session: the project it belongs to, by its name or the address of its repository. Without one, the workspace that was used last, or the one in front. */
  project?: string
  /** It goes in at once and nothing comes to the front: for what this person has said once and for all that it is to be so. */
  send?: true
}

/** Where a new session begins. `workspace`: null where none could be guessed, so that this person has to choose before it is sent. */
export type Start = { agent: Agent; way: Way; setup: Setup; workspace: Named | null }
/** A session that got something. `title`: as it was last known. */
export type Place = { agent: Agent; title: string } & ({ chat: string } | { session: InOrca; hostId?: string | null })
/** Where it goes, once that is settled. */
export type Goes = { to: 'place'; place: Place } | { to: 'new'; start: Start }

/**
 * Something in the box. `ready`: it waits for this person to look and send. `sending`: that takes a moment, as a chat is
 * opened for it. `sent`: it is in the session, or waits there until the agent is done with what it is at. `unsure`: it may
 * be in there; `why` says what to look at. `failed`: it is not, and all of it is in the box still.
 */
export type Ready = Omit<Handing, 'into' | 'send' | 'along'> & {
  id: string
  at: number
  along: Along[]
  goes: Goes
  state: 'ready' | 'sending' | 'sent' | 'unsure' | 'failed'
  why?: string
  /** This person wrote in it: when the same is handed over again, their words stay. */
  isChanged?: boolean
  /** What went to that session, and when, as long as nobody heard that it got in: it is looked for there before it goes once more. */
  tried?: { text: string; at: number }
}
/** What this person changes in the box before it is sent. `along`: what still goes along, each by its kind and id with a space between them. `start`: another agent, model or workspace for a new session, and then the same is proposed the next time. */
export type Changed = { words?: string; along?: string[]; into?: Into; start?: Start }
/** What the panel shows of it besides the words, when 发送 is pressed: whether it was sent already, where it goes, and of what goes along the `version` of each. */
export type Seen = { state: Ready['state']; goes: Goes; along: string[] }
export const seenOf = ({ state, goes, along }: Ready): Seen => ({ state, goes, along: along.map(({ version = '' }) => version) })

/** What is done with one kind of thing right before it is sent, as installing a skill. What is thrown is why it was not sent, in words for this person. */
export type Prepare = (one: Along, goes: Goes) => Promise<Pick<Along, 'text' | 'files'> | void>
/** It went in. `place`: the session that it is in now, also a new one. What was just begun has no name among the sessions yet: of a chat it is told at once (`chat`), and once more when it has one (`session` with its agent's own `sessionId`, and `hostId`); of a terminal only then. That can take a few minutes, and is not told when it was not found. */
export type Sent = { ready: Ready; place: Place }

/** `parts.hands` in the worker. */
export type Hands = {
  /**
   * Puts it into the box, in the place of what was there about the same and was not sent, though words that this person
   * wrote there stay; or sends it, and leaves alone what is there. What was to be sent and did not get there (`failed`,
   * `unsure`) waits in the box, where this person sees it: `drop` it if it is said elsewhere. Rejects only when nothing
   * was kept of it. `claim`: asked right before it goes into a session that is there, once all that takes time is over;
   * when that fails, nothing goes in.
   */
  hand(what: Handing, claim?: () => Promise<void>): Promise<Ready>
  /** What becomes of everything of one kind before it is sent. One for each kind, given once when the worker begins. */
  prepares(kind: string, prepare: Prepare): void
  /** Each time something went into a session, from the panel or from here. */
  whenSent(listener: (sent: Sent) => void): void
  /** The session that got something about this; null when there was none, or it is gone. */
  placeOf(about: string): Place | null
  /** With what something new would begin now. */
  usual(): Promise<Start>
  /** What is in the box now. */
  list(): Ready[]
  /** Throws it away. */
  drop(id: string): Promise<void>
  /** What became of one that was `tried`, as far as that is known by now: it is in the session, or surely is not and nothing brings it there any more. */
  whatBecame(ready: Ready): Promise<'in' | 'lost' | null>
}

declare module 'orca' {
  interface PluginRequests {
    /** Puts something into the box, or sends it. */
    'hands.hand': { input: Handing; output: Answer<Ready> }
    /** What is in the box, the newest first, and which sessions got something, by what that was about. */
    'hands.list': { output: Answer<{ ready: Ready[]; places: Record<string, Place> }> }
    'hands.change': { input: { id: string } & Changed; output: Answer<Ready> }
    /** Sends it. The answer is that it is on its way; what became of it is in the list, `sent` as well, until it is dropped. `seen`: what the panel shows of it; where that is not so any more, nothing is sent, and the answer is what it is now. The session comes to the front in Orca. */
    'hands.send': { input: { id: string; seen?: Seen } & Changed; output: Answer<Ready> }
    /** Throws it away. */
    'hands.drop': { input: { id: string }; output: Answer<null> }
    /** To the session that got something about this. */
    'hands.show': { input: { about: string }; output: Answer<null> }
  }
}
