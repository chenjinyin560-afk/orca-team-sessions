/**
 * What agents wrote down for this person to send (`team …`, see host/cli/part.mjs), between the panel and its worker. None
 * of it goes to the team server before it is sent.
 */
import type { Piece } from '../feishu/project/protocol'
import type { Agent, Answer, InOrca } from '../protocol'

/** `waiting`: for this person. `failed`: it was sent and did not get there; all of it is here still. `unsure`: it may have got there. `taken`: its agent took it back. */
export type AgentDraftState = 'waiting' | 'sending' | 'sent' | 'failed' | 'unsure' | 'dropped' | 'taken'

/**
 * `id`: a small number, as people and agents say it to each other. `seal`: tells what is shown here, all of it, from
 * anything else; another one as soon as a sign of it is different. Whatever is done with it, is done by the seal of what
 * was shown. `about`: as in 待办, `defect 5012345`. `who`: 小李的 Claude; of several that had a part in it, all. `session`:
 * where the last of those agents is, if Orca can open it. `sourceIds`: all of their sessions, by what the server calls them.
 * `press`: what the button says; `less`: a second one that sends only a part, '' where there is none. `typed`: the words as
 * this person has changed them and not sent them; `typedBefore`: the same of what the agent has changed since: they have to
 * say which it is to be. `sentText`: what was sent. `isKnown`: this person has read that it was sent. `unread`: why nobody
 * can tell now what it would send; it cannot be sent then. `asks`: of an `unsure` one, what they have to write to say where
 * the rest of it goes.
 */
export type AgentDraft = {
  id: number; seal: string; kind: string; about: string; state: AgentDraftState; at: number; endedAt?: number
  title: string; to: string; text: string; typed?: string; typedBefore?: string; sentText?: string; why?: string; said?: string; unread?: string; asks?: string
  facts: { name: string; value: string }[]; effects: string[]; files: { name: string; bytes: number }[]
  who: string; agent: Agent | null; sourceIds: string[]; session: InOrca | null; isUrgent: boolean; press: string; less: string; isKnown?: true
  /** The words are still on the computer that it was put on, and have to be looked at before anything can be sent. */
  isAway?: true
}

declare module 'orca' {
  interface PluginRequests {
    /** Those that wait, the newest first, and what became of the last ones. */
    'cli.drafts.list': { output: Answer<AgentDraft[]> }
    /**
     * `seal`: of what this person has before them; `text`: the words as they have changed them. `less`: only a part of it,
     * by its second button. Answers once it is there, or is not.
     */
    'cli.drafts.send': { input: { id: number; seal: string; text: string; less?: boolean; effects: string[] }; output: Answer<AgentDraft> }
    /** What is in one of its files, to look at before it is sent. */
    'cli.drafts.file': { input: { id: number; seal: string; nth: number; from: number }; output: Answer<Piece> }
    /** They open one of which the words are still somewhere else (`isAway`): it is there with them afterwards. */
    'cli.drafts.bring': { input: { id: number; seal: string }; output: Answer<null> }
    /** They do not want it; `why` goes to the agent. */
    'cli.drafts.drop': { input: { id: number; seal: string; why?: string }; output: Answer<null> }
    /** What they have changed and not sent. `isChosen`: they have decided between their words and those that the agent has written since. */
    'cli.drafts.type': { input: { id: number; seal: string; text: string; isChosen?: boolean }; output: Answer<null> }
    /** Of one that is `unsure`, they have looked whether it went out. */
    'cli.drafts.settle': { input: { id: number; seal: string; isSent: boolean; where?: string; isAll?: boolean }; output: Answer<null> }
    /** They have read that these were sent. */
    'cli.drafts.known': { input: { ids: number[] }; output: Answer<null> }
    'cli.greet': { input: { word: string }; output: null }
  }
  interface PluginPanelEvents {
    /** To one panel, which sends the word back by `cli.greet`: see known-panels.ts. */
    'cli.hello': { word: string }
  }
}
