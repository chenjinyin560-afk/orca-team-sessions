/** What goes over the line between the panel and the worker about what people have to do with each other's sessions; see `server/session-circle/`. */
import type { Agent, Answer, Person, Session } from '../protocol'

/**
 * What waits for this person at the server. `block` and `kind` say what it is, and with that what its row looks like.
 * `sessionId`: by what the server calls it. `quote`: what was said, or what else there is to know. `isNews`: nothing is
 * to be done about it.
 */
export type InboxItem = { id: number; key: string; block: string; kind: string; by: Person | null; sessionId: string | null; at: number; text: string; quote: string; about: Record<string, unknown>; isNews: boolean }

/** Somebody who may only read a session wrote what they would like to say there, and waits for its owner to let it in. `wish`: these words and no others, and just as the agent gets them; whoever writes something else makes another. `waits`: the owner agreed, and it goes in by itself, once the agent in a terminal rests, or once the computer is connected (`waitsFor`). */
export type Wish = Person & { wish: string; text: string; at: number; state: 'asked' | 'waits'; waitsFor: WaitsFor | null }
export type WaitsFor = 'rest' | 'computer'
/** `wishes`: for its owner all of them, for anyone else their own. `isReminded`: its owner was reminded that it waits for them. */
/** `note`: what the owner said to this person, or to the whole team, when they shared it. */
export type AboutSession = { wishes: Wish[]; isReminded: boolean; note?: { text: string; at: number; mayClose: boolean } | null }
/**
 * A session of somebody who left, for whoever got it and has not said what is to become of it. `why`: what tells that it
 * was not finished: what its agent was at then, or how its last words end; null: nothing does.
 */
export type LeftSession = Pick<Session, 'id' | 'title' | 'project' | 'branch' | 'updatedAt' | 'messages' | 'preview'> & { agent: Agent; owner: Person; why: 'waiting' | 'running' | 'asked' | 'unanswered' | 'promised' | null }
/** `held`: this person had stopped the agent, and it goes in once they have it go on. `waits`: see `Wish`, and `for` is what it waits for. `going`: that takes longer; both hear if it does not work out. */
export type LetIn = { sent: 'yes' | 'held' | 'waits' | 'going' | 'no'; for?: WaitsFor; why: string }

/**
 * The work of a session that was given to a colleague. `sent`: they have not taken it, or are about to, while a computer of
 * theirs makes the copy (`isTaking`), which can come to nothing. `taken`: they go on with it.
 * `given`: they gave it back with one `line`, and maybe a `branch`, and its owner has not taken that in. `goes`: what went
 * along. `sourceId`: only for the colleague, their session that goes on with it. `copyId`: the same as the server calls it,
 * for whoever may open that. `back`: who gets what comes of it: whoever gave it, or once they left the team, who has their
 * sessions now. `mine`: that is this person. `mayRecall`: it was this person who gave it, who alone can take it back.
 * `isGone`: the session is not on the server any more; the work of it can still be given back, and read.
 */
export type Pass = {
  id: string; sessionId: string; isGone?: true; title: string; from: Person; to: Person; back: Person; mine: boolean; mayRecall: boolean; words: string; goes: string[]; state: 'sent' | 'taken' | 'given'; isTaking?: true; at: number
  isPoked: boolean; line: string; branch: string; sourceId?: string | null; copyId: string | null
}
export type Passing = { userId: string; words: string; goes: string[] }
/** What either of the two does with it. */
export type PassStep = 'recall' | 'poke' | 'take' | 'refuse' | 'accept'

declare module 'orca' {
  interface PluginRequests {
    /** The newest first. */
    'session-circle.inbox': { output: Answer<InboxItem[]> }
    /** They were read, or are not to be there any more. */
    'session-circle.away': { input: { ids: number[] }; output: Answer<null> }
    'session-circle.about': { input: { id: string }; output: Answer<AboutSession> }
    'session-circle.wish': { input: { id: string; text: string }; output: Answer<null> }
    'session-circle.takeBackWish': { input: { id: string; wish: string }; output: Answer<null> }
    'session-circle.answerWish': { input: { id: string; wish: string; allow: boolean }; output: Answer<LetIn> }
    'session-circle.remind': { input: { id: string }; output: Answer<null> }
    /** What one person may do in a session of this person's from now on. */
    'session-circle.setRole': { input: { id: string; userId: string; role: 'view' | 'edit' }; output: Answer<null> }
    /** Once more that it is shared with them, as they have not looked at it. */
    'session-circle.tellAgain': { input: { id: string; userId: string }; output: Answer<null> }
    /** Says something to one person, about a session that both may open or about none. */
    'session-circle.write': { input: { userId: string; text: string; sessionId?: string }; output: Answer<null> }
    /** The unfinished ones first. */
    'session-circle.left': { output: Answer<LeftSession[]> }
    /** `back`: it was pressed by mistake. */
    'session-circle.decideLeft': { input: { id: string; what: 'taken' | 'done' | 'back' }; output: Answer<null> }
    /** What the owner said with sharing was read. */
    'session-circle.closeNote': { input: { id: string }; output: Answer<null> }
    'session-circle.passes': { output: Answer<Pass[]> }
    'session-circle.pass': { input: { id: string } & Passing; output: Answer<Pass> }
    /** `stays`: of one that was taken back: the colleague can open the session all the same, as its owner shared it with them otherwise. `permit`: of one that was taken: this computer makes the copy, and says so with that. Without one there is a copy already. */
    'session-circle.step': { input: { id: string; step: PassStep }; output: Answer<Partial<Pass> & { stays?: boolean; permit?: string }> }
    'session-circle.giveBack': { input: { id: string; line: string; branch: string }; output: Answer<null> }
  }
}
