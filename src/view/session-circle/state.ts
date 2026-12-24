/** What the panel knows of what people have to do with each other's sessions, and of what waits in the box to be sent. */
import type { Along, Place, Ready } from '../../hand-to-session'
import type { Person } from '../../protocol'
import type { TakeOverForm } from '../logic/take-over-form'
import type { AboutSession, InboxItem, LeftSession, Pass } from '../../session-circle/protocol'

/** `pass`: the work of one of this person's sessions goes to a colleague; `words`: what was said the last time. `giveBack`: it comes back. `write`: something is said to one person; `asked`: what they had asked; `about`: the row that is done with once something was said. */
export type CircleDialog =
  | { kind: 'pass'; key: string; words?: string }
  | { kind: 'giveBack'; pass: string }
  | { kind: 'write'; to: Person; sessionId?: string; title?: string; asked?: string; about?: InboxItem }

/** What a copy of a session is made for. `words`, `said`: what goes into it then, this person's and somebody else's; `asks`: the same for an agent that begins anew. `pass`: the hand-over that it is for; `left`: the session of somebody who left. `form`: what is filled in where 复制会话 asks first. */
export type GoesOn = { about: string; words: string; said?: Along; asks?: string; pass?: string; left?: string; form?: Partial<TakeOverForm> }

export type CircleState = {
  /** What waits for this person at the server, the newest first. */
  inbox: InboxItem[]
  passes: Pass[]
  /** What colleagues who left were at, as far as this person has not said what is to become of it; and what those are called, once none is left. */
  left: LeftSession[]
  leftNames: Record<string, string>
  /** By what the server calls the session. */
  abouts: Record<string, AboutSession>
  /** What is in the box, the newest first; and which session got what. */
  ready: Ready[]
  places: Record<string, Place>
  /** What was pressed and goes on, in this file's words: nothing is asked for twice. */
  doing: string[]
  /** What is to be found in the session that was opened for it: what was asked there at this time, and is answered. */
  sought: { sessionId: string; at: number } | null
  /** The key of the session that is being made a defect of. */
  defectOf: string | null
}

export const initialCircle = (): CircleState => ({ inbox: [], passes: [], left: [], leftNames: {}, abouts: {}, ready: [], places: {}, doing: [], sought: null, defectOf: null })

/** The server has this block. What is handed to a session needs no server. */
export const BLOCK = 'session-circle'
export const hasCircle = ({ status }: { status: { value: { blocks?: string[] } | null } }) => Boolean(status.value?.blocks?.includes(BLOCK))

export const passOf = ({ passes }: CircleState, sessionId: string | null) => (sessionId ? passes.find((one) => one.sessionId === sessionId) : undefined)
