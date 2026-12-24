/** What the panel hears of this person's accounts with the agents: which one has little left, and what to do about it. Nothing of it goes to the team server. */
import type { Agent, Answer, ListedSession } from '../protocol'

/** Another account of the same agent that can be used instead. `id`: null for the login that is not kept by Orca. `left`: in percent; null where Orca does not know. */
export type OtherAccount = { id: string | null; name: string; left: number | null }

/**
 * An account that is used now and has little left, or nothing.
 * `id`: the same as long as it is about the same account and the same span of time, and another one once that begins anew.
 * `name`: what its owner calls it; '' where the agent has only one here. `of`: what of it, where an agent counts its models
 * apart. `accountId`: as in OtherAccount. `left`: in percent. `span`: whether that is for some hours, a week or a month. `endsAt`: when it is used up if this
 * goes on as it did lately, which is an estimate; null where that says nothing. `backAt`: when all of it is there again.
 * `sessions`: those of this person's that are open here and surely use it, as “我的” lists them, which need not have been
 * looked at. `unsure`: how many more are open of which nobody can tell which account they use. `follows`: whether sessions that are open go on with
 * another account once that is chosen; else only new ones do.
 */
export type Short = {
  id: string
  agent: Agent
  accountId: string | null
  name: string
  of: string
  left: number
  span: 'hours' | 'week' | 'month'
  endsAt: number | null
  backAt: number | null
  sessions: ListedSession[]
  unsure: number
  others: OtherAccount[]
  follows: boolean
}
/**
 * `goOn`: how many sessions had stopped because the account before was used up, and go on now. `inChats` and `inTerminals`:
 * how many of the agent's are open: in a chat, one goes on with the other account from the next message on; of one in a
 * terminal, Orca asks in its own window. `apart`: what those are called that cannot go on with the other account, as it does
 * not find what was said in them.
 */
export type Switched = { goOn: number; inChats: number; inTerminals: number; apart: string[] }

declare module 'orca' {
  interface PluginRequests {
    'accounts.short': { output: Answer<Short[]> }
    'accounts.switch': { input: { agent: string; accountId: string | null }; output: Answer<Switched> }
  }
}
