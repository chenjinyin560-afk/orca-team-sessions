/** The session that is open: what was read of its conversation, and where its reader is in it. Its facts are in its record. */
import type { Failure } from '../protocol'
import type { Sent } from './logic/composer'
import type { Conversation } from './logic/conversation'
import { START, type Following } from './logic/following'
import type { Read } from './store'

export type Opened = {
  /** The key of its record. */
  key: string
  conversation: Read<Conversation>
  following: Following
  /** Asking for the page before the oldest one: going on, or why it did not work. */
  older: { reading: boolean; failure: Failure | null }
  /** The server has the conversation anew, so it was read again from its newest page: said until an older page is read. */
  replaced: boolean
  /** The words it was found by, which are marked wherever they stand; none for a session that was not searched for. */
  sought: string[]
  /** What is in the box was written on an earlier visit, and not touched since. */
  fromBefore: boolean
  /** The messages sent from here that are in the session and not in the conversation yet. */
  sent: Sent[]
}

export const justOpened = (key: string, sought: string[], hasDraft: boolean): Opened => ({
  key, conversation: { value: null, reading: true, failure: null }, following: START, older: { reading: false, failure: null },
  replaced: false, sought, fromBefore: hasDraft, sent: []
})
