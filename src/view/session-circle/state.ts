/** What the panel knows of what waits for this person at the server, and of what waits in the box to be sent. */
import type { Place, Ready } from '../../hand-to-session'
import type { Failure } from '../../protocol'
import type { InboxItem } from '../../session-circle/protocol'

export type CircleState = {
  /** What waits for this person at the server, the newest first. */
  inbox: InboxItem[]
  /** That is known, if only from the last time. */
  isInboxKnown: boolean
  /** Why that is not what is there now. */
  unread: Failure | null
  /** What is in the box, the newest first; and which session got what. */
  ready: Ready[]
  places: Record<string, Place>
  /** What was pressed and goes on, in this file's words: nothing is asked for twice. */
  doing: string[]
}

export const initialCircle = (): CircleState => ({ inbox: [], isInboxKnown: false, unread: null, ready: [], places: {}, doing: [] })

/** The server has this block. What is handed to a session needs no server. */
export const BLOCK = 'session-circle'
export const hasCircle = ({ status }: { status: { value: { blocks?: string[] } | null } }) => Boolean(status.value?.blocks?.includes(BLOCK))
