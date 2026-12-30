/** The session that is open: what was read of its conversation, and where its reader is in it. Its facts are in its record. */
import type { Failure } from '../protocol'
import type { Conversation, Wholes } from './logic/conversation'
import { START, type Following } from './logic/following'
import type { Folds } from './parts/folded'
import type { Read } from './store'

/** Where a reader is in a conversation: so many pixels below the upper edge of the turn that began then. */
export type Place = { at: number; offset: number }
/** What is kept of a session for the next time it is opened. `seen`: the time of the newest that was read in it; `place` null: at the end. */
export type Mark = { seen: number; place: Place | null }

export type Opened = {
  /** The key of its record. */
  key: string
  /** What its conversation was asked for by, see `readAs` in records.ts: what is known of it holds for that name alone. */
  readAs: string | null
  conversation: Read<Conversation>
  following: Following
  /** Where its reader is to be brought, once for each such place. */
  place: Place | null
  /** What came after this time came while its reader was away: a line says so, until they write something. */
  line: number | null
  /** Asking for the page before the oldest one: going on, or why it did not work. `waits`: there is one, which its computer has not brought yet. */
  older: { reading: boolean; failure: Failure | null; waits?: true }
  /** The server has the conversation anew, so it was read again from its newest page: said until an older page is read. */
  replaced: boolean
  /** The words it was found by, which are marked wherever they stand; none for a session that was not searched for. */
  sought: string[]
  /** What its reader opened of what is folded, and all of the texts of which they wanted more than the beginning. */
  folds: Folds
  wholes: Wholes
  /** What is looked for in it. The words stay for the next time. */
  find: { isOpen: boolean; words: string }
  /** What is in the box was written on an earlier visit, and not touched since. */
  fromBefore: boolean
  /** Somebody pasted a picture or dropped a file here, which cannot be sent: that is said until they type. */
  wantsFiles: boolean
  /** When this person asked to write into it last: the cursor is in the box then. */
  toBox: number
  /** Its writer read that colleagues see it by now, and what is in the box was begun before that: sending it once more sends it. */
  knowsWhoSees: boolean
  /** Whether its agent is at work, as far as it was seen here; null while nothing is known of it. And when it was last seen to go on, after it had stopped or waited for its owner, with the time of the newest that was known of the session by then: see `quietSince`. */
  runs: boolean | null
  wentOn: number
  newestThen: number
  /** The messages of which nobody knows whether they arrived, by their ids, and since when that is known the conversation was read: only then can this person look for them there. */
  lookedFor: string[]
}

export const justOpened = (key: string, sought: string[], hasDraft: boolean): Opened => ({
  key, readAs: null, conversation: { value: null, reading: true, failure: null }, following: START, place: null, line: null, older: { reading: false, failure: null },
  replaced: false, sought, folds: {}, wholes: {}, find: { isOpen: false, words: '' }, fromBefore: hasDraft, wantsFiles: false, toBox: 0, knowsWhoSees: false, runs: null, wentOn: 0, newestThen: 0, lookedFor: []
})
